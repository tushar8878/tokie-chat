document.addEventListener('DOMContentLoaded', async () => {
  lucide.createIcons();

  const msgInput = document.getElementById('msgInput');
  if (msgInput) {
    msgInput.addEventListener('input', (e) => {
      const hasText = e.target.value.trim().length > 0;
      document.getElementById('sendBtn').classList.toggle('hidden', !hasText);
      document.getElementById('micBtn').classList.toggle('hidden', hasText);
      
      if (activeReceiverId) {
        sendTypingSignal(activeReceiverId);
      }
    });
  }

  applySavedWallpaper();

  // Story file input listener fix
  const storyInput = document.getElementById('storyUploadInput');
  if (storyInput) {
    storyInput.addEventListener('change', function() {
      previewStoryUpload(this);
    });
  }

  document.addEventListener('click', (e) => {
    const emojiTray = document.getElementById('doubleTapEmojiTray');
    if (emojiTray && !emojiTray.contains(e.target) && !e.target.closest('.bubble')) {
      emojiTray.classList.add('hidden');
    }
    const mainEmoji = document.getElementById('mainEmojiPickerModal');
    if (mainEmoji && !mainEmoji.contains(e.target) && !e.target.closest('button[title="Emoji Tray"]')) {
      mainEmoji.classList.add('hidden');
    }
    const dropMenu = document.getElementById('chatOptionsMenuDropdown');
    if (dropMenu && !dropMenu.contains(e.target) && !e.target.closest('.dot-menu-btn')) {
      dropMenu.classList.add('hidden');
    }
    const panelDrop = document.getElementById('masterPanelDropdown');
    if (panelDrop && !panelDrop.contains(e.target) && !e.target.closest('.panel-dot-btn')) {
      panelDrop.classList.add('hidden');
    }
    const msgMenu = document.getElementById('messageActionPopup');
    if (msgMenu && !msgMenu.contains(e.target) && !e.target.closest('.bubble')) {
      msgMenu.classList.add('hidden');
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && (activeReceiverId !== null || activeGroupId !== null)) {
      exitChatWindow();
    }
  });

  const cachedPass = sessionStorage.getItem('tokie_vault_pass');
  if (cachedPass) {
    try {
      document.getElementById('authModal').classList.add('hidden');
      await loadUserProfile();
      await loadStories();
      await loadAcceptedFriends();

      const savedReceiverId = sessionStorage.getItem('tokie_active_receiver_id');
      const savedGroupId = sessionStorage.getItem('tokie_active_group_id');
      const savedTitle = sessionStorage.getItem('tokie_active_title');
      const savedAvatar = sessionStorage.getItem('tokie_active_avatar');

      if (savedGroupId) { selectGroup(savedGroupId, savedTitle, savedAvatar, false); }
      else if (savedReceiverId) { selectContact(savedReceiverId, savedTitle, savedAvatar, false); }
      else { exitChatWindow(); }

      if (pollInterval) clearInterval(pollInterval);
      pollInterval = setInterval(() => {
        fetchAndDecryptMessages();
        loadAcceptedFriends(true);
        pollCallSignals();
        syncUserOnlineActivity();
      }, 1200);

      setInterval(checkActiveSessionConcurrency, 3000);
    } catch (e) {}
  }
});

let activeReceiverId = null;
let activeGroupId = null;
let pollInterval = null;
let currentTab = 'chats';

let isChatSelectMode = false;
let selectedChatsSet = new Set();

let mediaRecorder = null;
let audioChunks = [];
let voiceStream = null;
let recordStartTime = null;
let timerInterval = null;
let autoStopTimeout = null;
let isRecordingCancelled = false;

let lastKnownMsgId = 0;
let pendingNotifyContact = null;

let activeReplyMessage = null;
let targetReactionMsgId = null;
let selectedMessageForAction = null;
let lastTypingSentTime = 0;

let pendingSignupEmail = "";
let pendingForgotEmail = "";
let resendTimerInterval = null;
let resendCountdown = 60;

const keyCache = {};

function getWhatsAppDefaultAvatar() {
  return "data:image/svg+xml;utf8," + encodeURIComponent(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="#8492a6" width="100%" height="100%">
      <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 3c1.66 0 3 1.34 3 3s-1.34 3-3 3-3-1.34-3-3 1.34-3 3-3zm0 14.2c-2.5 0-4.71-1.28-6-3.22.03-1.99 4-3.08 6-3.08 1.99 0 5.97 1.09 6 3.08-1.29 1.94-3.5 3.22-6 3.22z"/>
    </svg>
  `);
}

function getHiddenChatsList() {
  try {
    return JSON.parse(localStorage.getItem('tokie_hidden_chats') || '[]');
  } catch(e) {
    return [];
  }
}

function addChatToHiddenList(chatIdentifier) {
  const hidden = getHiddenChatsList();
  if (!hidden.includes(chatIdentifier)) {
    hidden.push(chatIdentifier);
    localStorage.setItem('tokie_hidden_chats', JSON.stringify(hidden));
  }
}

function unhideChat(chatIdentifier) {
  let hidden = getHiddenChatsList();
  hidden = hidden.filter(id => id !== chatIdentifier);
  localStorage.setItem('tokie_hidden_chats', JSON.stringify(hidden));
}

// ------------------- 📞 CALL HISTORY & LOCAL LOGS ENGINE -------------------
function saveCallLog(targetId, name, avatar, isVideo, direction, status, duration = "00:00") {
  try {
    let logs = JSON.parse(localStorage.getItem('tokie_call_history_logs') || '[]');
    const newLog = {
      id: Date.now(),
      target_id: targetId,
      name: name || 'User',
      avatar: avatar || getWhatsAppDefaultAvatar(),
      isVideo: isVideo,
      direction: direction, // 'incoming' or 'outgoing'
      status: status, // 'completed', 'missed', 'declined'
      duration: duration,
      timestamp: new Date().toISOString()
    };
    logs.unshift(newLog);
    if (logs.length > 50) logs.pop();
    localStorage.setItem('tokie_call_history_logs', JSON.stringify(logs));
    if (currentTab === 'calls') loadCallHistory();
  } catch (e) {}
}

async function logCallToChat(targetId, isVideo, statusText, durationStr = "") {
  if (!targetId) return;
  try {
    const textPayload = JSON.stringify({
      is_call_event: true,
      text: `${statusText} ${durationStr ? '• ' + durationStr : ''}`,
      isVideo: isVideo
    });

    const encData = await encryptMessage(textPayload, targetId, null);
    const formData = new FormData();
    formData.append('receiver_id', targetId);
    formData.append('ciphertext', encData.ciphertext);
    formData.append('iv', encData.iv);
    formData.append('msg_type', 'call_log');
    formData.append('csrf_token', document.getElementById('csrf_token').value);

    await fetch('messages.php', { method: 'POST', body: formData });
    fetchAndDecryptMessages();
    loadAcceptedFriends(true);
  } catch (e) {}
}

function loadCallHistory() {
  const container = document.getElementById('callHistoryList');
  if (!container) return;

  const logs = JSON.parse(localStorage.getItem('tokie_call_history_logs') || '[]');

  if (logs.length === 0) {
    container.innerHTML = `
      <div style="padding: 40px 20px; color: var(--text-muted); font-size: 13px; text-align: center;">
        <i data-lucide="phone-missed" style="width: 36px; height: 36px; stroke-width: 1.5; color: var(--accent-gold); margin-bottom: 10px; display: inline-block;"></i>
        <p>Koi call history nahi hai. Calls karne ke baad yahan record dikhega!</p>
      </div>`;
    lucide.createIcons();
    return;
  }

  let html = '';
  logs.forEach(c => {
    const timeStr = new Date(c.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const dateStr = new Date(c.timestamp).toLocaleDateString([], { month: 'short', day: 'numeric' });
    const isMissed = c.status === 'missed' || c.status === 'declined';

    let iconHtml = '';
    if (c.direction === 'incoming') {
      iconHtml = isMissed
        ? '<i data-lucide="phone-missed" style="width:14px; height:14px; color:#ef4444;"></i>'
        : '<i data-lucide="phone-incoming" style="width:14px; height:14px; color:#10b981;"></i>';
    } else {
      iconHtml = '<i data-lucide="phone-outgoing" style="width:14px; height:14px; color:#3b82f6;"></i>';
    }

    const typeIcon = c.isVideo
      ? '<i data-lucide="video" style="width:13px; height:13px; vertical-align:middle; margin-right:3px;"></i>'
      : '<i data-lucide="phone" style="width:13px; height:13px; vertical-align:middle; margin-right:3px;"></i>';

    html += `
      <div class="chat-item call-log-card" onclick="selectContact(${c.target_id}, '${escapeHtml(c.name).replace(/'/g, "\\'")}', '${c.avatar}')">
        <div class="chat-avatar-wrap">
          <img src="${c.avatar}" class="chat-avatar">
          <span class="call-type-badge">${typeIcon}</span>
        </div>
        <div class="chat-details">
          <div class="chat-title-row">
            <h4 style="font-size:14px; font-weight:700; color:#0f172a;">${escapeHtml(c.name)}</h4>
            <span class="timestamp">${dateStr}, ${timeStr}</span>
          </div>
          <div class="call-log-subrow">
            <span class="call-status-indicator">${iconHtml} <b style="font-weight:600; color:${isMissed ? '#ef4444' : 'var(--text-muted)'};">${c.direction === 'incoming' ? (isMissed ? 'Missed' : 'Incoming') : 'Outgoing'}</b> • ${c.duration}</span>
            <span class="call-user-id">ID: ${c.target_id}</span>
          </div>
        </div>
        <button class="call-redial-btn" onclick="event.stopPropagation(); selectContact(${c.target_id}, '${escapeHtml(c.name).replace(/'/g, "\\'")}', '${c.avatar}'); startCall(${c.isVideo});" title="Callback">
          <i data-lucide="${c.isVideo ? 'video' : 'phone'}"></i>
        </button>
      </div>
    `;
  });

  container.innerHTML = html;
  lucide.createIcons();
}

// ------------------- 📸 STORIES & VIEWERS TRACKING ENGINE -------------------
let activeViewingStoryId = null;

function triggerStoryUpload() {
  const input = document.getElementById('storyUploadInput');
  if (input) {
    input.value = '';
    input.click();
  }
}

async function previewStoryUpload(input) {
  if (input.files && input.files[0]) {
    const file = input.files[0];
    showToast("Processing", "Compressing story image...");
    try {
      const compressedBase64 = await compressImage(file, 1000, 0.75);
      document.getElementById('storyPreviewImg').src = compressedBase64;
      document.getElementById('storyCaptionInput').value = '';
      document.getElementById('storyCreatorModal').classList.remove('hidden');
    } catch (err) {
      showToast("Error", "Failed to load image");
    }
  }
}

async function uploadStoryWithCaption() {
  const imgElement = document.getElementById('storyPreviewImg');
  const caption = document.getElementById('storyCaptionInput').value.trim();
  const base64Img = imgElement.src;

  if (!base64Img) {
    showToast("Action Required", "No image selected!");
    return;
  }

  showToast("Uploading...", "Publishing your story...");
  const formData = new FormData();
  formData.append('action', 'upload_story');
  formData.append('image_data', base64Img);
  formData.append('caption', caption);
  formData.append('csrf_token', document.getElementById('csrf_token').value);

  try {
    const res = await fetch('stories.php', { method: 'POST', body: formData });
    const data = await res.json();
    if (data.status === 'success') {
      showToast("Success", "Story Uploaded!");
      document.getElementById('storyCreatorModal').classList.add('hidden');
      loadStories();
    } else {
      alert(data.message || "Failed to upload story");
    }
  } catch (e) {
    alert("Connection error while uploading story.");
  }
}

async function loadStories() {
  const tray = document.getElementById('storiesTrayContainer');
  if (!tray) return;

  try {
    const res = await fetch('stories.php?action=get_stories');
    const stories = await res.json();

    let html = `
      <div class="story-bubble add-story" onclick="triggerStoryUpload()">
        <div class="story-ring add-ring"><i data-lucide="plus"></i></div>
        <span>Story</span>
      </div>
    `;

    stories.forEach(s => {
      const avatar = s.avatar ? s.avatar : getWhatsAppDefaultAvatar();
      const viewedList = JSON.parse(localStorage.getItem('tokie_viewed_stories') || '[]');
      const isSeen = (viewedList.includes(s.id) || s.is_mine == 1) ? 'seen-ring' : 'active-ring';

      html += `
        <div class="story-bubble" onclick="openStoryViewer(${s.user_id}, '${escapeHtml(s.fullname).replace(/'/g, "\\'")}', '${avatar}', '${s.image_url}', '${escapeHtml(s.caption || '').replace(/'/g, "\\'")}', ${s.id}, ${s.is_mine || 0})">
          <div class="story-ring ${isSeen}" id="storyRing_${s.id}"><img src="${avatar}"></div>
          <span>${escapeHtml(s.fullname.split(' ')[0])}</span>
        </div>
      `;
    });

    tray.innerHTML = html;
    lucide.createIcons();
  } catch (e) {}
}

async function openStoryViewer(userId, userName, userAvatar, imageUrl, caption, storyId, isMine) {
  activeViewingStoryId = storyId;
  document.getElementById('storyUserName').innerText = userName;
  document.getElementById('storyUserAvatar').src = userAvatar;
  document.getElementById('storyDisplayImg').src = imageUrl;
  document.getElementById('storyDisplayCaption').innerText = caption;
  
  let viewersFooter = document.getElementById('storyViewersFooter');
  if (!viewersFooter) {
    viewersFooter = document.createElement('div');
    viewersFooter.id = 'storyViewersFooter';
    viewersFooter.className = 'story-viewers-footer hidden';
    document.querySelector('.viewer-box').appendChild(viewersFooter);
  }

  if (isMine) {
    viewersFooter.classList.remove('hidden');
    viewersFooter.innerHTML = `<span id="storyViewCountBadge" onclick="openStoryViewersList(${storyId})" style="cursor:pointer; padding: 12px; background: rgba(0,0,0,0.8); color:#fff; display:block; text-align:center; font-size:13px; font-weight:700;"><i data-lucide="eye" style="width:16px;height:16px;vertical-align:middle;margin-right:4px;"></i> Seen by <b id="viewersNum">0</b> people (Click to view names)</span>`;
    fetchStoryViewCount(storyId);
  } else {
    viewersFooter.classList.add('hidden');
    recordStoryView(storyId);
    
    let viewedList = JSON.parse(localStorage.getItem('tokie_viewed_stories') || '[]');
    if (!viewedList.includes(storyId)) {
      viewedList.push(storyId);
      localStorage.setItem('tokie_viewed_stories', JSON.stringify(viewedList));
    }
    const ringEl = document.getElementById(`storyRing_${storyId}`);
    if (ringEl) {
      ringEl.classList.remove('active-ring');
      ringEl.classList.add('seen-ring');
    }
  }

  document.getElementById('storyViewerModal').classList.remove('hidden');
  lucide.createIcons();
}

async function recordStoryView(storyId) {
  try {
    const fd = new FormData();
    fd.append('action', 'view_story');
    fd.append('story_id', storyId);
    fd.append('csrf_token', document.getElementById('csrf_token').value);
    await fetch('stories.php', { method: 'POST', body: fd });
  } catch(e) {}
}

async function fetchStoryViewCount(storyId) {
  try {
    const res = await fetch(`stories.php?action=get_story_viewers&story_id=${storyId}`);
    const data = await res.json();
    if (data.status === 'success') {
      const badge = document.getElementById('viewersNum');
      if (badge) badge.innerText = data.viewers.length;
    }
  } catch(e) {}
}

async function openStoryViewersList(storyId) {
  try {
    const res = await fetch(`stories.php?action=get_story_viewers&story_id=${storyId}`);
    const data = await res.json();
    
    const existingModal = document.getElementById('storyViewersModalOverlay');
    if (existingModal) existingModal.remove();

    let viewersContent = '';
    
    if (!data.viewers || data.viewers.length === 0) {
      viewersContent = '<div style="padding: 30px; text-align: center; color: #64748b; font-size: 13px; font-weight: 600;">No views yet</div>';
    } else {
      data.viewers.forEach(v => {
        const av = v.avatar && v.avatar.trim() !== '' ? v.avatar : getWhatsAppDefaultAvatar();
        const viewTime = new Date(v.viewed_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        
        viewersContent += `
          <div style="display: flex; align-items: center; justify-content: space-between; padding: 10px 14px; background: #f8fafc; border-radius: 12px; border: 1px solid #e2e8f0; margin-bottom: 8px;">
            <div style="display: flex; align-items: center; gap: 12px;">
              <img src="${av}" style="width: 40px; height: 40px; border-radius: 50%; object-fit: cover; border: 2px solid #10b981;">
              <div>
                <span style="font-weight: 700; font-size: 14px; color: #0f172a; display: block;">${escapeHtml(v.fullname)}</span>
                <span style="font-size: 12px; color: #64748b;">@${escapeHtml(v.username)} (ID: ${v.id})</span>
              </div>
            </div>
            <span style="font-size: 11px; color: #64748b; font-weight: 600; background: #e2e8f0; padding: 3px 8px; border-radius: 8px;">${viewTime}</span>
          </div>`;
      });
    }

    const listHtml = `
      <div class="auth-overlay" id="storyViewersModalOverlay" style="position: fixed; inset: 0; background: rgba(0,0,0,0.6); backdrop-filter: blur(5px); z-index: 999999; display: flex; align-items: center; justify-content: center;" onclick="this.remove()">
        <div class="auth-card" onclick="event.stopPropagation()" style="max-width: 400px; width: 90%; background: #ffffff; border-radius: 20px; padding: 24px; box-shadow: 0 25px 50px rgba(0,0,0,0.2); text-align: left;">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px; border-bottom: 1px solid #e2e8f0; padding-bottom: 12px;">
            <h3 style="font-size: 18px; font-weight: 800; color: #0f172a; margin: 0;">Story Viewers</h3>
            <button class="icon-btn" onclick="document.getElementById('storyViewersModalOverlay').remove()" style="background: #f1f5f9; border: none; width: 32px; height: 32px; border-radius: 50%; cursor: pointer; display: flex; align-items: center; justify-content: center;"><i data-lucide="x" style="width: 18px; height: 18px;"></i></button>
          </div>
          <div style="max-height: 300px; overflow-y: auto;">
            ${viewersContent}
          </div>
        </div>
      </div>`;
    
    document.body.insertAdjacentHTML('beforeend', listHtml);
    if (window.lucide) lucide.createIcons();
  } catch(e) {
    showToast("Error", "Could not load viewers list");
  }
}

function closeStoryViewer() {
  document.getElementById('storyViewerModal').classList.add('hidden');
  activeViewingStoryId = null;
}

// ------------------- 🎨 WALLPAPER / CHAT BACKGROUND FIX -------------------
function openWallpaperModal() {
  const modal = document.getElementById('wallpaperModal');
  if (modal) {
    modal.classList.remove('hidden');
    modal.style.display = 'flex';
  }
  if (window.lucide) lucide.createIcons();
}

function closeWallpaperModal() {
  const modal = document.getElementById('wallpaperModal');
  if (modal) {
    modal.classList.add('hidden');
    modal.style.display = 'none';
  }
}

window.openWallpaperModal = openWallpaperModal;
window.closeWallpaperModal = closeWallpaperModal;

function applySavedWallpaper() {
  const customWall = localStorage.getItem('tokie_custom_wallpaper');
  const presetWall = localStorage.getItem('tokie_preset_wallpaper');
  const chatWin = document.getElementById('chatWindow');
  const msgContainer = document.getElementById('messagesContainer');
  if (!chatWin) return;

  if (customWall) {
    if (customWall.includes('uploads/avatars/') || customWall.includes('unsplash')) {
      localStorage.removeItem('tokie_custom_wallpaper');
      chatWin.style.backgroundImage = '';
      if (msgContainer) msgContainer.style.background = '';
      return;
    }
    chatWin.style.backgroundImage = `linear-gradient(rgba(255, 255, 255, 0.75), rgba(255, 255, 255, 0.85)), url('${customWall}')`;
    chatWin.style.backgroundSize = 'cover';
    chatWin.style.backgroundPosition = 'center';
    if (msgContainer) msgContainer.style.background = 'transparent';
  } else if (presetWall) {
    let bgGradient = '';
    if (presetWall === 'preset_sky_blue') bgGradient = 'linear-gradient(180deg, #e0f2fe 0%, #bae6fd 100%)';
    else if (presetWall === 'preset_cream') bgGradient = 'linear-gradient(180deg, #fef3c7 0%, #fde68a 100%)';
    else if (presetWall === 'preset_white_minimal') bgGradient = 'linear-gradient(180deg, #ffffff 0%, #f1f5f9 100%)';
    else if (presetWall === 'preset_lavender') bgGradient = 'linear-gradient(180deg, #f3e8ff 0%, #e9d5ff 100%)';
    else if (presetWall === 'preset_mint') bgGradient = 'linear-gradient(180deg, #ecfdf5 0%, #d1fae5 100%)';
    else if (presetWall === 'preset_peach') bgGradient = 'linear-gradient(180deg, #fff1f2 0%, #ffe4e6 100%)';
    else if (presetWall === 'preset_matrix') bgGradient = 'radial-gradient(circle at 50% 50%, #022c22 0%, #06090e 100%)';
    else if (presetWall === 'preset_nebula') bgGradient = 'radial-gradient(circle at 50% 50%, #2e1065 0%, #06090e 100%)';
    else if (presetWall === 'preset_space') bgGradient = 'radial-gradient(circle at 50% 50%, #0f172a 0%, #020617 100%)';
    
    chatWin.style.backgroundImage = bgGradient;
    if (msgContainer) msgContainer.style.background = 'transparent';
  } else { 
    chatWin.style.backgroundImage = 'none'; 
    if (msgContainer) msgContainer.style.background = '#fafafa';
  }
}

function setWallpaper(k) { 
  localStorage.removeItem('tokie_custom_wallpaper'); 
  localStorage.setItem('tokie_preset_wallpaper', k); 
  applySavedWallpaper(); 
  showToast("Success", "Theme Applied!"); 
  closeWallpaperModal(); 
}

function uploadCustomWallpaper(input) {
  if (!input.files || !input.files[0]) return;
  const reader = new FileReader();
  reader.onload = (e) => {
    localStorage.removeItem('tokie_preset_wallpaper');
    localStorage.setItem('tokie_custom_wallpaper', e.target.result);
    applySavedWallpaper();
    showToast("Success", "Wallpaper Set!");
    closeWallpaperModal();
  };
  reader.readAsDataURL(input.files[0]);
  input.value = '';
}

function resetWallpaper() { 
  localStorage.removeItem('tokie_custom_wallpaper'); 
  localStorage.removeItem('tokie_preset_wallpaper'); 
  applySavedWallpaper(); 
  showToast("Reset", "Wallpaper Reset"); 
  closeWallpaperModal(); 
}

// ------------------- 🔘 MULTI-SELECT CHATS ENGINE -------------------
function toggleMasterPanelMenu(e) {
  e.stopPropagation();
  const dropdown = document.getElementById('masterPanelDropdown');
  if (dropdown) dropdown.classList.toggle('hidden');
}

function toggleChatSelectMode() {
  isChatSelectMode = true;
  selectedChatsSet.clear();
  document.getElementById('masterPanelDropdown').classList.add('hidden');
  document.getElementById('chatSelectActionBar').classList.remove('hidden');
  updateSelectedChatsCount();
  loadAcceptedFriends();
}

function cancelChatSelectMode() {
  isChatSelectMode = false;
  selectedChatsSet.clear();
  document.getElementById('chatSelectActionBar').classList.add('hidden');
  loadAcceptedFriends();
}

function handleChatCheckboxClick(e, chatIdentifier) {
  e.stopPropagation();
  if (e.target.checked) {
    selectedChatsSet.add(chatIdentifier);
  } else {
    selectedChatsSet.delete(chatIdentifier);
  }
  updateSelectedChatsCount();
}

function updateSelectedChatsCount() {
  const countSpan = document.getElementById('selectedChatsCount');
  if (countSpan) {
    countSpan.innerText = `${selectedChatsSet.size} selected`;
  }
}

async function deleteSelectedChats() {
  if (selectedChatsSet.size === 0) {
    showToast("Action Required", "Pehle kam se kam ek chat select karein!");
    return;
  }

  if (!confirm(`Remove ${selectedChatsSet.size} chat(s) from your chats screen? (They will still remain in 'My Friends')`)) return;

  const csrf = document.getElementById('csrf_token').value;
  showToast("Removing...", "Removing selected chats from screen.");

  for (const item of selectedChatsSet) {
    const [type, id] = item.split('_');
    const fd = new FormData();
    fd.append('action', 'clear_chat');
    fd.append('csrf_token', csrf);
    if (type === 'group') fd.append('group_id', id);
    else fd.append('receiver_id', id);
    try { await fetch('messages.php', { method: 'POST', body: fd }); } catch(e){}

    addChatToHiddenList(item);
  }

  showToast("Success", "Chats Removed Successfully!");
  cancelChatSelectMode();
  exitChatWindow();
  loadAcceptedFriends();
}

// ------------------- 🎙️ 15 SECONDS ROBUST VOICE RECORDER ENGINE -------------------
async function toggleVoiceRecording() {
  if (!activeReceiverId && !activeGroupId) {
    showToast("Action Required", "Pehle kisi chat ko select karein!");
    return;
  }

  if (mediaRecorder && mediaRecorder.state === "recording") {
    isRecordingCancelled = false;
    clearTimeout(autoStopTimeout);
    mediaRecorder.stop();
    return;
  }

  try {
    voiceStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    audioChunks = [];
    isRecordingCancelled = false;

    let mimeType = 'audio/webm';
    if (!MediaRecorder.isTypeSupported('audio/webm')) {
      if (MediaRecorder.isTypeSupported('audio/mp4')) {
        mimeType = 'audio/mp4';
      } else if (MediaRecorder.isTypeSupported('audio/ogg')) {
        mimeType = 'audio/ogg';
      }
    }

    mediaRecorder = new MediaRecorder(voiceStream, { mimeType: mimeType });

    mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) {
        audioChunks.push(e.data);
      }
    };

    mediaRecorder.onstop = async () => {
      clearInterval(timerInterval);
      clearTimeout(autoStopTimeout);
      document.getElementById('recordingIndicator').classList.add('hidden');
      document.getElementById('msgInput').classList.remove('hidden');
      document.getElementById('micBtn').classList.remove('active-rec');

      if (voiceStream) {
        voiceStream.getTracks().forEach(track => track.stop());
        voiceStream = null;
      }

      if (!isRecordingCancelled && audioChunks.length > 0) {
        const audioBlob = new Blob(audioChunks, { type: mimeType });
        const reader = new FileReader();
        reader.onloadend = async () => {
          const base64Audio = reader.result;
          showToast("Encrypting", "Encrypting Voice Note...");
          await sendEncryptedAudio(base64Audio);
        };
        reader.readAsDataURL(audioBlob);
      }
    };

    mediaRecorder.start(100);
    recordStartTime = Date.now();

    document.getElementById('msgInput').classList.add('hidden');
    document.getElementById('recordingIndicator').classList.remove('hidden');
    document.getElementById('micBtn').classList.add('active-rec');

    timerInterval = setInterval(() => {
      const elapsed = Math.floor((Date.now() - recordStartTime) / 1000);
      const secs = Math.min(15, elapsed);
      document.getElementById('recordingTimer').innerText = `Recording 0:${String(secs).padStart(2, '0')} / 0:15`;
    }, 500);

    autoStopTimeout = setTimeout(() => {
      if (mediaRecorder && mediaRecorder.state === "recording") {
        isRecordingCancelled = false;
        mediaRecorder.stop();
        showToast("Auto Send", "15s limit reached. Sending voice note...");
      }
    }, 15000);

    lucide.createIcons();
  } catch (err) {
    showToast("Permission Denied", "Microphone permission denied!");
  }
}

function cancelVoiceRecording() {
  if (mediaRecorder && mediaRecorder.state === "recording") {
    isRecordingCancelled = true;
    clearTimeout(autoStopTimeout);
    mediaRecorder.stop();
    showToast("Cancelled", "Recording Cancelled");
  }
}

// ------------------- 🟢 ONLINE, LAST SEEN & TYPING ENGINE -------------------
async function sendTypingSignal(targetId) {
  const now = Date.now();
  if (now - lastTypingSentTime > 2000) {
    lastTypingSentTime = now;
    const fd = new FormData();
    fd.append('action', 'ping');
    fd.append('typing_to', targetId);
    try { await fetch('activity.php', { method: 'POST', body: fd }); } catch(e){}
  }
}

async function syncUserOnlineActivity() {
  const fd = new FormData();
  fd.append('action', 'ping');
  fd.append('typing_to', '0');
  try { await fetch('activity.php', { method: 'POST', body: fd }); } catch(e){}

  if (activeReceiverId) {
    try {
      const res = await fetch(`activity.php?action=get_status&target_id=${activeReceiverId}`);
      const data = await res.json();
      const statusLabel = document.getElementById('chatHeaderSub');
      if (statusLabel) {
        if (data.typing) {
          statusLabel.innerHTML = `<span class="status-typing">typing...</span>`;
        } else if (data.online) {
          statusLabel.innerHTML = `<span style="color:#22c55e;">● Online</span>`;
        } else {
          statusLabel.innerHTML = `<span style="color:var(--text-muted);">${data.text}</span>`;
        }
      }
    } catch(e){}
  }
}

// ------------------- AUDIO SYNTHESIZERS -------------------
function playOutgoingTickSound() {
  try {
    const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(1050, audioCtx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(1550, audioCtx.currentTime + 0.045);

    gain.gain.setValueAtTime(0.35, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.045);

    osc.connect(gain);
    gain.connect(audioCtx.destination);

    osc.start();
    osc.stop(audioCtx.currentTime + 0.045);
  } catch (e) {}
}

function playIncomingChimeSound() {
  try {
    const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const now = audioCtx.currentTime;

    const osc1 = audioCtx.createOscillator();
    const gain1 = audioCtx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(587.33, now);
    gain1.gain.setValueAtTime(0.22, now);
    gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc1.connect(gain1);
    gain1.connect(audioCtx.destination);
    osc1.start(now);
    osc1.stop(now + 0.22);

    const osc2 = audioCtx.createOscillator();
    const gain2 = audioCtx.createGain();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(880.00, now + 0.08);
    gain2.gain.setValueAtTime(0.28, now + 0.08);
    gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    osc2.connect(gain2);
    gain2.connect(audioCtx.destination);
    osc2.start(now + 0.08);
    osc2.stop(now + 0.38);
  } catch (e) {}
}

function triggerIncomingPopup(senderName, avatar, snippetText, senderId) {
  playIncomingChimeSound();

  const banner = document.getElementById('msgNotifyBanner');
  document.getElementById('notifySenderName').innerText = senderName;
  document.getElementById('notifySenderAvatar').src = avatar || getWhatsAppDefaultAvatar();
  document.getElementById('notifySnippet').innerText = snippetText;

  pendingNotifyContact = { id: senderId, name: senderName, avatar: avatar };

  banner.classList.remove('hidden');
  banner.classList.add('show-banner');

  setTimeout(() => {
    banner.classList.remove('show-banner');
    setTimeout(() => banner.classList.add('hidden'), 350);
  }, 4000);
}

function handleNotifyClick() {
  if (pendingNotifyContact) {
    selectContact(pendingNotifyContact.id, pendingNotifyContact.name, pendingNotifyContact.avatar);
    document.getElementById('msgNotifyBanner').classList.add('hidden');
  }
}

// ------------------- PAIR-BASED E2EE KEY ENGINE -------------------
async function getConversationKey(targetReceiverId, targetGroupId) {
  const myId = parseInt(document.getElementById('session_user_id').value || '0');
  let roomIdentifier = "";

  if (targetGroupId) {
    roomIdentifier = `tokie_group_room_${targetGroupId}`;
  } else if (targetReceiverId) {
    const otherId = parseInt(targetReceiverId);
    const minId = Math.min(myId, otherId);
    const maxId = Math.max(myId, otherId);
    roomIdentifier = `tokie_direct_pair_${minId}_${maxId}`;
  } else {
    roomIdentifier = `tokie_default_room`;
  }

  if (keyCache[roomIdentifier]) return keyCache[roomIdentifier];

  const enc = new TextEncoder();
  const keyMaterial = await window.crypto.subtle.importKey(
    "raw", enc.encode(roomIdentifier), { name: "PBKDF2" }, false, ["deriveKey"]
  );

  const derivedKey = await window.crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: enc.encode("TokieMasterSalt_2026_UniversalMesh"),
      iterations: 100000,
      hash: "SHA-256"
    },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );

  keyCache[roomIdentifier] = derivedKey;
  return derivedKey;
}

async function encryptMessage(plainText, targetReceiverId, targetGroupId) {
  const enc = new TextEncoder();
  const iv = window.crypto.getRandomValues(new Uint8Array(12));
  const key = await getConversationKey(targetReceiverId, targetGroupId);
  const ciphertext = await window.crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv },
    key,
    enc.encode(plainText)
  );

  return {
    ciphertext: btoa(String.fromCharCode(...new Uint8Array(ciphertext))),
    iv: btoa(String.fromCharCode(...iv))
  };
}

async function decryptMessage(cipherBase64, ivBase64, targetReceiverId, targetGroupId) {
  try {
    const ciphertext = Uint8Array.from(atob(cipherBase64), c => c.charCodeAt(0));
    const iv = Uint8Array.from(atob(ivBase64), c => c.charCodeAt(0));
    const key = await getConversationKey(targetReceiverId, targetGroupId);
    const decrypted = await window.crypto.subtle.decrypt(
      { name: "AES-GCM", iv: iv },
      key,
      ciphertext
    );
    return new TextDecoder().decode(decrypted);
  } catch (e) {
    return "🔒 [Encrypted Message]";
  }
}

// ------------------- LOAD "MY FRIENDS" TAB -------------------
async function loadMyFriendsList() {
  const container = document.getElementById('myFriendsList');
  if (!container) return;
  try {
    const res = await fetch('friends.php?action=get_friends');
    const friends = await res.json();
    const actualFriends = friends.filter(f => f.req_status === 'accepted' || (f.req_status !== 'pending'));

    if (actualFriends.length === 0) {
      container.innerHTML = `
        <div style="padding: 40px 20px; color: var(--text-muted); font-size: 13px; text-align: center;">
          <i data-lucide="user-plus" style="width: 36px; height: 36px; stroke-width: 1.5; color: var(--accent-gold); margin-bottom: 10px; display: inline-block;"></i>
          <p>Aapka koi friend add nahi hai. <b>"Add Friends"</b> tab se logo ko request bhejein!</p>
        </div>`;
      lucide.createIcons();
      return;
    }

    let html = '';
    actualFriends.forEach(f => {
      const avatarImg = f.avatar && f.avatar.trim() !== '' ? f.avatar : getWhatsAppDefaultAvatar();
      html += `
        <div class="chat-item user-explore-item" onclick="selectContact(${f.id}, '${escapeHtml(f.fullname).replace(/'/g, "\\'")}', '${avatarImg}')">
          <img src="${avatarImg}" class="chat-avatar">
          <div class="chat-details">
            <h4>${escapeHtml(f.fullname)}</h4>
            <p class="preview-text">@${escapeHtml(f.username)}</p>
          </div>
          <div class="action-btn-wrap">
            <button class="btn-chat-accept" style="padding: 6px 12px; font-size: 11px;"><i data-lucide="message-circle" style="width:12px;height:12px;"></i> Chat</button>
          </div>
        </div>
      `;
    });
    container.innerHTML = html;
    lucide.createIcons();
  } catch(e) {}
}

// ------------------- EXACT USERNAME SEARCH (STRICT MATCH) -------------------
async function loadUsersToExplore(searchQuery = '') {
  const list = document.getElementById('exploreUsersList');
  if (!searchQuery.trim()) {
    list.innerHTML = `
      <div style="padding: 40px 20px; color: var(--text-muted); font-size: 13px; text-align: center;">
        <i data-lucide="user-search" style="width: 36px; height: 36px; stroke-width: 1.5; color: var(--accent-gold); margin-bottom: 10px; display: inline-block;"></i>
        <p>Kisi ko add karne ke liye upar search bar me unka exact <b>@username</b> search karein.</p>
      </div>
    `;
    lucide.createIcons();
    return;
  }

  try {
    const res = await fetch(`friends.php?action=search_users&q=${encodeURIComponent(searchQuery)}`);
    const users = await res.json();
    list.innerHTML = '';

    if (users.length === 0) {
      list.innerHTML = `<div style="padding: 30px 20px; color: var(--text-muted); font-size: 13px; text-align: center;">No user found with exact username "<b>${escapeHtml(searchQuery)}</b>".</div>`;
      return;
    }

    users.forEach(u => {
      let actionBtn = '';
      if (u.relation === 'none') {
        actionBtn = `<button class="btn-req send" onclick="sendFriendReq(${u.id})">Add Friend</button>`;
      } else if (u.relation === 'sent') {
        actionBtn = `<span class="badge-req">Request Sent</span>`;
      } else if (u.relation === 'received') {
        actionBtn = `
          <button class="btn-req accept" onclick="respondFriendReq(${u.id}, 'accepted')">Accept</button>
          <button class="btn-req reject" onclick="respondFriendReq(${u.id}, 'rejected')">Reject</button>
        `;
      } else if (u.relation === 'friends') {
        actionBtn = `<span class="badge-req friends"><i data-lucide="check"></i> Friends</span>`;
      }

      const avatarImg = u.avatar ? u.avatar : getWhatsAppDefaultAvatar();
      const div = document.createElement('div');
      div.className = 'chat-item user-explore-item';
      div.innerHTML = `
        <img src="${avatarImg}" class="chat-avatar" onclick="selectContact(${u.id}, '${escapeHtml(u.fullname).replace(/'/g, "\\'")}', '${avatarImg}')" style="cursor:pointer;">
        <div class="chat-details" onclick="selectContact(${u.id}, '${escapeHtml(u.fullname).replace(/'/g, "\\'")}', '${avatarImg}')" style="cursor:pointer;">
          <h4>${escapeHtml(u.fullname)}</h4>
          <p class="preview-text">@${escapeHtml(u.username)}</p>
        </div>
        <div class="action-btn-wrap">${actionBtn}</div>
      `;
      list.appendChild(div);
    });
    lucide.createIcons();
  } catch (e) {}
}

async function sendFriendReq(receiverId) {
  const formData = new FormData();
  formData.append('action', 'send_request');
  formData.append('receiver_id', receiverId);
  const res = await fetch('friends.php', { method: 'POST', body: formData });
  const data = await res.json();
  if (data.status === 'success') {
    showToast("Success", "Friend Request Sent!");
    loadUsersToExplore(document.getElementById('globalSearchInput').value);
    loadAcceptedFriends();
  }
}

async function respondFriendReq(senderId, response) {
  const formData = new FormData();
  formData.append('action', 'respond_request');
  formData.append('sender_id', senderId);
  formData.append('response', response);
  const res = await fetch('friends.php', { method: 'POST', body: formData });
  const data = await res.json();
  if (data.status === 'success') {
    showToast("Success", response === 'accepted' ? "Friend Added!" : "Request Rejected");
    loadUsersToExplore(document.getElementById('globalSearchInput').value);
    loadAcceptedFriends();
  }
}

// ------------------- LOAD CHAT LIST -------------------
async function loadAcceptedFriends(silent = false) {
  try {
    const [friendsRes, groupsRes] = await Promise.all([
      fetch('friends.php?action=get_friends'),
      fetch('groups.php?action=get_my_groups')
    ]);
    const friends = await friendsRes.json();
    const groups = await groupsRes.json();
    const list = document.getElementById('acceptedFriendsList');
    if (!silent) list.innerHTML = '';

    const hiddenList = getHiddenChatsList();

    let html = '';
    const myId = parseInt(document.getElementById('session_user_id').value || '0');

    groups.forEach(g => {
      const chatKey = `group_${g.id}`;
      if (hiddenList.includes(chatKey) && activeGroupId != g.id) return;

      const isActive = activeGroupId == g.id ? 'active' : '';
      const avatar = g.avatar ? g.avatar : getWhatsAppDefaultAvatar();
      const isChecked = selectedChatsSet.has(chatKey) ? 'checked' : '';
      const checkboxHTML = isChatSelectMode ? `<input type="checkbox" class="chat-item-checkbox" ${isChecked} onchange="handleChatCheckboxClick(event, '${chatKey}')">` : '';

      html += `<div id="groupRow_${g.id}" class="chat-item group-item ${isActive}" onclick="selectGroup(${g.id}, '${escapeHtml(g.name).replace(/'/g, "\\'")}', '${avatar}')">${checkboxHTML}<div class="chat-avatar-wrap"><img src="${avatar}" class="chat-avatar group-avatar-shape"></div><div class="chat-details"><div class="chat-title-row"><h4 class="group-title-label"><i data-lucide="users" class="grp-icon"></i> ${escapeHtml(g.name)}</h4></div><p class="preview-text">${g.member_count} members</p></div></div>`;
    });

    friends.forEach(f => {
      const chatKey = `direct_${f.id}`;
      const avatarImg = f.avatar && f.avatar.trim() !== '' ? f.avatar : getWhatsAppDefaultAvatar();
      const isActive = activeReceiverId == f.id ? 'active' : '';
      const unreadCount = parseInt(f.unread_count) || 0;
      const isIncomingReq = (f.req_status === 'pending' && f.req_sender_id != myId);
      const isOutgoingReq = (f.req_status === 'pending' && f.req_sender_id == myId);

      const isChecked = selectedChatsSet.has(chatKey) ? 'checked' : '';
      const checkboxHTML = isChatSelectMode ? `<input type="checkbox" class="chat-item-checkbox" ${isChecked} onchange="handleChatCheckboxClick(event, '${chatKey}')">` : '';

      if (isIncomingReq) {
        html += `
          <div id="contactRow_${f.id}" class="chat-item pending-request-card ${isActive}" onclick="selectContact(${f.id}, '${escapeHtml(f.fullname).replace(/'/g, "\\'")}', '${avatarImg}')">
            ${checkboxHTML}
            <div class="chat-avatar-wrap">
              <img src="${avatarImg}" class="chat-avatar">
              <span class="online-indicator" style="background-color: var(--accent-gold);"></span>
            </div>
            <div class="chat-details">
              <div class="chat-title-row">
                <h4 class="bold-name">${escapeHtml(f.fullname)}</h4>
                <span class="req-pulsing-tag">New Request</span>
              </div>
              <p class="preview-text" style="color: var(--accent-gold); font-weight: 600;">@${escapeHtml(f.username)} sent you a request</p>
              <div class="chat-req-actions" onclick="event.stopPropagation()">
                <button class="btn-chat-accept" onclick="respondFriendReq(${f.id}, 'accepted')"><i data-lucide="check" style="width:13px;height:13px;"></i> Accept</button>
                <button class="btn-chat-reject" onclick="respondFriendReq(${f.id}, 'rejected')">Reject</button>
              </div>
            </div>
          </div>
        `;
        return;
      }

      if (hiddenList.includes(chatKey) && activeReceiverId != f.id && unreadCount === 0) return;

      let previewText = `@${escapeHtml(f.username)}`;
      let timeFormatted = '';
      let isUnreadHighlight = (unreadCount > 0 && activeReceiverId != f.id);

      if (f.last_msg_time) {
        timeFormatted = new Date(f.last_msg_time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        if (isUnreadHighlight) previewText = '💬 New Message';
        else if (f.last_msg_type === 'image') previewText = '📷 Photo';
        else if (f.last_msg_type === 'audio') previewText = '🎤 Voice Note';
        else if (f.last_msg_type === 'doc') previewText = '📄 Document';
        else if (f.last_msg_type === 'call_log') previewText = '📞 Call Log';
        else previewText = '🔒 Encrypted message';
      } else if (isOutgoingReq) {
        previewText = '⏳ Friend Request Sent (Pending)';
      }

      const unreadBadgeHTML = isUnreadHighlight ? `<span class="unread-count-badge">${unreadCount}</span>` : '';

      html += `
        <div id="contactRow_${f.id}" class="chat-item ${isActive} ${isUnreadHighlight ? 'unread-glow-row' : ''}" onclick="selectContact(${f.id}, '${escapeHtml(f.fullname).replace(/'/g, "\\'")}', '${avatarImg}')">
          ${checkboxHTML}
          <div class="chat-avatar-wrap"><img src="${avatarImg}" class="chat-avatar"><span class="online-indicator"></span></div>
          <div class="chat-details">
            <div class="chat-title-row">
              <h4 class="${isUnreadHighlight ? 'bold-name' : ''}">${escapeHtml(f.fullname)}</h4>
              <span class="timestamp">${timeFormatted}</span>
            </div>
            <div class="chat-sub-row">
              <p class="preview-text">${previewText}</p>
              ${unreadBadgeHTML}
            </div>
          </div>
        </div>
      `;
    });

    if (!html) {
      list.innerHTML = `<div style="padding: 30px 20px; color: var(--text-muted); font-size: 13px; text-align: center;">No active chats right now. Click on <b>"My Friends"</b> to start chatting!</div>`;
    } else {
      list.innerHTML = html;
    }
    lucide.createIcons();
  } catch (err) {}
}

// ------------------- TOGGLE CHAT / WELCOME VIEW -------------------
function selectGroup(id, name, imgUrl, shouldFocusMobile = true) {
  if (isChatSelectMode) return;
  unhideChat(`group_${id}`);
  activeReceiverId = null; 
  activeGroupId = id;
  sessionStorage.setItem('tokie_active_group_id', id);
  sessionStorage.setItem('tokie_active_title', name);
  sessionStorage.setItem('tokie_active_avatar', imgUrl);
  
  document.getElementById('welcomePlaceholderScreen').classList.add('hidden');
  document.getElementById('chatNavbar').classList.remove('hidden');
  document.getElementById('messagesContainer').classList.remove('hidden');
  document.getElementById('chatInputWrapper').classList.remove('hidden');

  document.getElementById('chatHeaderTitle').innerText = name;
  document.getElementById('chatHeaderImg').src = imgUrl;
  document.getElementById('chatHeaderSub').innerHTML = '<i data-lucide="shield-check" class="small-shield"></i> Group Vault • Tap to Manage';
  document.getElementById('navVideoCallBtn').style.display = 'none';
  document.getElementById('navAudioCallBtn').style.display = 'none';

  document.querySelectorAll('.chat-item').forEach(item => item.classList.remove('active'));
  const targetRow = document.getElementById(`groupRow_${id}`);
  if (targetRow) targetRow.classList.add('active');

  if (shouldFocusMobile && window.innerWidth <= 768) {
    document.getElementById('masterPanel').style.display = 'none';
    document.getElementById('chatWindow').style.display = 'flex';
  }

  lastKnownMsgId = 0;
  fetchAndDecryptMessages();

  if (pollInterval) clearInterval(pollInterval);
  pollInterval = setInterval(() => {
    fetchAndDecryptMessages();
    loadAcceptedFriends(true);
    pollCallSignals();
    syncUserOnlineActivity();
  }, 1200);

  lucide.createIcons();
}

function selectContact(id, title, imgUrl, shouldFocusMobile = true) {
  if (isChatSelectMode) return;
  unhideChat(`direct_${id}`);
  activeGroupId = null; 
  activeReceiverId = id;
  sessionStorage.setItem('tokie_active_receiver_id', id);
  sessionStorage.setItem('tokie_active_title', title);
  sessionStorage.setItem('tokie_active_avatar', imgUrl);

  document.getElementById('welcomePlaceholderScreen').classList.add('hidden');
  document.getElementById('chatNavbar').classList.remove('hidden');
  document.getElementById('messagesContainer').classList.remove('hidden');
  document.getElementById('chatInputWrapper').classList.remove('hidden');

  document.getElementById('chatHeaderTitle').innerText = title;
  document.getElementById('chatHeaderImg').src = imgUrl;
  document.getElementById('chatHeaderSub').innerHTML = '<span style="color:#22c55e;">Connecting...</span>';
  document.getElementById('navVideoCallBtn').style.display = 'flex';
  document.getElementById('navAudioCallBtn').style.display = 'flex';

  document.querySelectorAll('.chat-item').forEach(item => item.classList.remove('active'));
  const targetRow = document.getElementById(`contactRow_${id}`);
  if (targetRow) targetRow.classList.add('active');

  if (shouldFocusMobile && window.innerWidth <= 768) {
    document.getElementById('masterPanel').style.display = 'none';
    document.getElementById('chatWindow').style.display = 'flex';
  }

  lastKnownMsgId = 0;
  fetchAndDecryptMessages();
  loadAcceptedFriends(true);
  syncUserOnlineActivity();

  if (pollInterval) clearInterval(pollInterval);
  pollInterval = setInterval(() => {
    fetchAndDecryptMessages();
    loadAcceptedFriends(true);
    pollCallSignals();
    syncUserOnlineActivity();
  }, 1200);

  lucide.createIcons();
}

function exitChatWindow() {
  activeReceiverId = null; 
  activeGroupId = null;
  lastKnownMsgId = 0;
  sessionStorage.removeItem('tokie_active_receiver_id');
  sessionStorage.removeItem('tokie_active_group_id');
  sessionStorage.removeItem('tokie_active_title');
  sessionStorage.removeItem('tokie_active_avatar');

  document.getElementById('welcomePlaceholderScreen').classList.remove('hidden');
  document.getElementById('chatNavbar').classList.add('hidden');
  document.getElementById('messagesContainer').classList.add('hidden');
  document.getElementById('chatInputWrapper').classList.add('hidden');

  document.querySelectorAll('.chat-item').forEach(item => item.classList.remove('active'));
  if (window.innerWidth <= 768) {
    document.getElementById('masterPanel').style.display = 'flex';
    document.getElementById('chatWindow').style.display = 'none';
  }
  lucide.createIcons();
}

// ------------------- SEND & FETCH MESSAGES -------------------
async function sendEncryptedMessage() {
  const input = document.getElementById('msgInput');
  const text = input.value.trim();
  if (!text || (!activeReceiverId && !activeGroupId)) return;

  try {
    const encData = await encryptMessage(text, activeReceiverId, activeGroupId);
    const formData = new FormData();
    if (activeGroupId) formData.append('group_id', activeGroupId);
    else formData.append('receiver_id', activeReceiverId);
    if (activeReplyMessage) formData.append('reply_to_id', activeReplyMessage.id);

    formData.append('ciphertext', encData.ciphertext);
    formData.append('iv', encData.iv);
    formData.append('msg_type', 'text');
    formData.append('csrf_token', document.getElementById('csrf_token').value);

    const res = await fetch('messages.php', { method: 'POST', body: formData });
    const data = await res.json();
    if (data.status === 'success') {
      playOutgoingTickSound();
      input.value = '';
      cancelReply();
      fetchAndDecryptMessages();
      loadAcceptedFriends(true);
    } else {
      alert(data.message || "Message failed");
    }
  } catch (err) {}
}

// 📎 ATTACHMENT & DOCUMENT UPLOADER
async function sendChatDocument(fileInput) {
  if (!fileInput.files || !fileInput.files[0] || (!activeReceiverId && !activeGroupId)) {
    fileInput.value = '';
    return;
  }
  const file = fileInput.files[0];
  showToast("Encrypting", "Encrypting & Sending File...");

  const reader = new FileReader();
  reader.onload = async (e) => {
    const filePayload = JSON.stringify({
      name: file.name,
      size: (file.size / 1024).toFixed(1) + ' KB',
      data: e.target.result
    });

    const encData = await encryptMessage(filePayload, activeReceiverId, activeGroupId);
    const formData = new FormData();
    if (activeGroupId) formData.append('group_id', activeGroupId);
    else formData.append('receiver_id', activeReceiverId);
    if (activeReplyMessage) formData.append('reply_to_id', activeReplyMessage.id);
    formData.append('ciphertext', encData.ciphertext);
    formData.append('iv', encData.iv);
    formData.append('msg_type', 'doc');
    formData.append('csrf_token', document.getElementById('csrf_token').value);

    const res = await fetch('messages.php', { method: 'POST', body: formData });
    const data = await res.json();
    if (data.status === 'success') {
      playOutgoingTickSound();
      cancelReply();
      fetchAndDecryptMessages();
      loadAcceptedFriends(true);
    }
  };
  reader.readAsDataURL(file);
  fileInput.value = '';
}

async function sendChatImage(fileInput) {
  if (!fileInput.files || !fileInput.files[0] || (!activeReceiverId && !activeGroupId)) {
    if (!activeReceiverId && !activeGroupId) showToast("Action Required", "Pehle kisi chat ko select karein!");
    fileInput.value = '';
    return;
  }
  showToast("Encrypting", "Encrypting & Sending Photo...");
  try {
    const compressedBase64 = await compressImage(fileInput.files[0]);
    const encData = await encryptMessage(compressedBase64, activeReceiverId, activeGroupId);
    const formData = new FormData();
    if (activeGroupId) formData.append('group_id', activeGroupId);
    else formData.append('receiver_id', activeReceiverId);
    if (activeReplyMessage) formData.append('reply_to_id', activeReplyMessage.id);
    formData.append('ciphertext', encData.ciphertext);
    formData.append('iv', encData.iv);
    formData.append('msg_type', 'image');
    formData.append('csrf_token', document.getElementById('csrf_token').value);
    const res = await fetch('messages.php', { method: 'POST', body: formData });
    const data = await res.json();
    if (data.status === 'success') { 
      playOutgoingTickSound();
      cancelReply(); 
      fetchAndDecryptMessages(); 
      loadAcceptedFriends(true); 
    } else { 
      alert(data.message); 
    }
  } catch (err) {}
  fileInput.value = '';
}

async function sendEncryptedAudio(audioBase64) {
  try {
    const encData = await encryptMessage(audioBase64, activeReceiverId, activeGroupId);
    const formData = new FormData();
    if (activeGroupId) formData.append('group_id', activeGroupId);
    else formData.append('receiver_id', activeReceiverId);
    if (activeReplyMessage) formData.append('reply_to_id', activeReplyMessage.id);
    formData.append('ciphertext', encData.ciphertext);
    formData.append('iv', encData.iv);
    formData.append('msg_type', 'audio');
    formData.append('csrf_token', document.getElementById('csrf_token').value);
    const res = await fetch('messages.php', { method: 'POST', body: formData });
    const data = await res.json();
    if (data.status === 'success') {
      playOutgoingTickSound();
      cancelReply(); 
      fetchAndDecryptMessages(); 
      loadAcceptedFriends(true);
    }
  } catch (err) {}
}

async function fetchAndDecryptMessages() {
  if (!activeReceiverId && !activeGroupId) return;
  try {
    const fetchUrl = activeGroupId ? `messages.php?group_id=${activeGroupId}` : `messages.php?receiver_id=${activeReceiverId}`;
    const res = await fetch(fetchUrl);
    if (res.status === 401) { window.location.href = 'logout.php'; return; }

    const messages = await res.json();
    const myUserId = document.getElementById('session_user_id').value;
    const container = document.getElementById('messagesContainer');
    const msgMap = {};
    messages.forEach(m => { msgMap[m.id] = m; });

    let htmlBuffer = '';
    let maxIdInBatch = lastKnownMsgId;

    for (const msg of messages) {
      const msgIdNum = parseInt(msg.id);
      const isNewArrival = (lastKnownMsgId > 0 && msgIdNum > lastKnownMsgId);
      if (msgIdNum > maxIdInBatch) maxIdInBatch = msgIdNum;

      const isOutgoing = msg.sender_id == myUserId;
      const timeStr = new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

      if (msg.is_deleted == 1) {
        htmlBuffer += `<div class="msg-group ${isOutgoing ? 'outgoing' : 'incoming'}"><div class="bubble deleted-msg"><i data-lucide="ban" class="deleted-icon"></i><span class="deleted-text">Message deleted</span><span class="msg-time">${timeStr}</span></div></div>`;
        continue;
      }

      const otherPartyId = activeGroupId ? null : (isOutgoing ? msg.receiver_id : msg.sender_id);
      const decryptedContent = await decryptMessage(msg.encrypted_payload, msg.iv, otherPartyId, activeGroupId);

      // 🌟 WHATSAPP STYLE IN-CHAT CALL LOG CARD
      let callLogData = null;
      if (msg.msg_type === 'call_log' || (typeof decryptedContent === 'string' && decryptedContent.includes('"is_call_event":true'))) {
        try {
          callLogData = JSON.parse(decryptedContent);
        } catch(e) {
          callLogData = { is_call_event: true, text: decryptedContent, isVideo: false };
        }
      }

      if (callLogData) {
        const isVideoCall = !!callLogData.isVideo;
        const callTitle = isVideoCall ? 'Video call' : 'Voice call';
        const callDesc = callLogData.text || 'Call';
        const isMissed = callDesc.toLowerCase().includes('declined') || callDesc.toLowerCase().includes('missed') || callDesc.toLowerCase().includes('no answer');

        htmlBuffer += `
          <div class="msg-group ${isOutgoing ? 'outgoing' : 'incoming'}">
            <div class="bubble call-chat-bubble ${isOutgoing ? 'outgoing-call' : 'incoming-call'}" onclick="startCall(${isVideoCall})" title="Tap to callback">
              <div class="call-bubble-icon ${isMissed ? 'icon-missed' : 'icon-active'}">
                <i data-lucide="${isVideoCall ? 'video' : (isMissed ? 'phone-missed' : 'phone')}"></i>
              </div>
              <div class="call-bubble-details">
                <span class="call-bubble-title">${escapeHtml(callTitle)}</span>
                <span class="call-bubble-desc ${isMissed ? 'desc-missed' : ''}">${escapeHtml(callDesc)}</span>
              </div>
              <div class="msg-meta-row">
                <span class="msg-time">${timeStr}</span>
              </div>
            </div>
          </div>
        `;
        continue;
      }

      if (!isOutgoing && isNewArrival) {
        const senderName = msg.sender_name || document.getElementById('chatHeaderTitle').innerText;
        const senderAvatar = msg.sender_avatar || getWhatsAppDefaultAvatar();
        const preview = msg.msg_type === 'image' ? '📷 Photo' : (msg.msg_type === 'audio' ? '🎤 Voice' : (msg.msg_type === 'doc' ? '📄 Document' : decryptedContent));
        triggerIncomingPopup(senderName, senderAvatar, preview, msg.sender_id);
      }

      let replyQuoteMarkup = '';
      if (msg.reply_to_id && msgMap[msg.reply_to_id]) {
        const refMsg = msgMap[msg.reply_to_id];
        let refText = "Encrypted media";
        try { refText = await decryptMessage(refMsg.encrypted_payload, refMsg.iv, otherPartyId, activeGroupId); } catch(e){}
        if (refMsg.msg_type === 'image') refText = "📷 Photo";
        if (refMsg.msg_type === 'audio') refText = "🎤 Voice Note";
        if (refMsg.msg_type === 'doc') refText = "📄 Document";
        const refSender = refMsg.sender_id == myUserId ? "You" : (refMsg.sender_name || "Friend");
        replyQuoteMarkup = `<div class="quoted-reply-box"><span class="quoted-sender">${escapeHtml(refSender)}</span><p class="quoted-snippet">${escapeHtml(refText.substring(0, 45))}</p></div>`;
      }

      let contentMarkup = '';
      if (msg.msg_type === 'image') {
        contentMarkup = `<img src="${decryptedContent}" class="chat-bubble-image">`;
      } else if (msg.msg_type === 'audio') {
        contentMarkup = `
          <div class="voice-wave-container">
            <audio controls src="${decryptedContent}" class="custom-audio-player"></audio>
          </div>`;
      } else if (msg.msg_type === 'doc') {
        try {
          const docObj = JSON.parse(decryptedContent);
          contentMarkup = `
            <a href="${docObj.data}" download="${escapeHtml(docObj.name)}" class="bubble-doc">
              <div class="doc-icon-wrap"><i data-lucide="file-text"></i></div>
              <div class="doc-info">
                <span class="doc-filename">${escapeHtml(docObj.name)}</span>
                <span class="doc-filesize">${escapeHtml(docObj.size)} • Click to Download</span>
              </div>
            </a>`;
        } catch(e) {
          contentMarkup = `<span style="font-style:italic;">📄 Attachment File</span>`;
        }
      } else {
        contentMarkup = escapeHtml(decryptedContent);
      }

      let receiptMarkup = '';
      if (isOutgoing && !activeGroupId) {
        receiptMarkup = msg.is_read == 1 ? '<i data-lucide="check-check" class="read-receipt blue-tick"></i>' : '<i data-lucide="check" class="read-receipt single-tick"></i>';
      }

      const groupSenderLabel = (activeGroupId && !isOutgoing) ? `<span class="group-sender-name">${escapeHtml(msg.sender_name)}</span>` : '';
      const editedBadge = msg.is_edited == 1 ? '<span class="edited-label">(edited)</span>' : '';

      let reactionsBadgeMarkup = '';
      if (msg.reactions_data) {
        const rList = msg.reactions_data.split(',');
        const uniqueReactions = {};
        rList.forEach(r => { const [emoji] = r.split(':'); uniqueReactions[emoji] = (uniqueReactions[emoji] || 0) + 1; });
        let rBadgeContent = '';
        for (const [emoji, count] of Object.entries(uniqueReactions)) {
          rBadgeContent += `<span class="single-reaction-badge">${emoji} ${count > 1 ? count : ''}</span>`;
        }
        reactionsBadgeMarkup = `<div class="msg-reactions-container">${rBadgeContent}</div>`;
      }

      const snippetForReply = msg.msg_type === 'image' ? 'Photo' : (msg.msg_type === 'audio' ? 'Voice Note' : (msg.msg_type === 'doc' ? 'Document' : decryptedContent.substring(0, 30)));
      const senderNameForReply = isOutgoing ? 'You' : (msg.sender_name || document.getElementById('chatHeaderTitle').innerText);

      const arrivalAnimClass = isNewArrival ? (isOutgoing ? 'new-outgoing-anim' : 'new-incoming-anim') : '';

      htmlBuffer += `
        <div class="msg-group ${isOutgoing ? 'outgoing' : 'incoming'} ${arrivalAnimClass}">
          ${groupSenderLabel}
          <div class="bubble ${msg.msg_type === 'image' ? 'bubble-image' : ''} ${msg.msg_type === 'audio' ? 'bubble-audio' : ''}"
               ondblclick="handleMessageDoubleTap(event, ${msg.id})"
               onclick="openMessageActionPopup(event, ${msg.id}, '${senderNameForReply}', '${snippetForReply}', ${isOutgoing}, '${escapeHtml(decryptedContent).replace(/'/g, "\\'")}', '${msg.msg_type}')"
               title="Tap to interact">
            ${replyQuoteMarkup}
            ${contentMarkup}
            <div class="msg-meta-row">${editedBadge}<span class="msg-time">${timeStr} ${receiptMarkup}</span></div>
            ${reactionsBadgeMarkup}
          </div>
        </div>
      `;
    }

    lastKnownMsgId = maxIdInBatch;
    container.innerHTML = htmlBuffer;
    lucide.createIcons();
    container.scrollTop = container.scrollHeight;
  } catch (err) {}
}

// ------------------- 🗑️ MESSAGE ACTIONS (EDIT, DELETE & CLEAR CHAT) -------------------
async function deleteMessageForEveryone(msgId) {
  if (!confirm("Delete this message for everyone?")) return;
  const formData = new FormData();
  formData.append('action', 'delete_message');
  formData.append('message_id', msgId);
  formData.append('csrf_token', document.getElementById('csrf_token').value);

  try {
    const res = await fetch('messages.php', { method: 'POST', body: formData });
    const data = await res.json();
    if (data.status === 'success') {
      showToast("Success", "Message Deleted!");
      fetchAndDecryptMessages();
    } else {
      alert(data.message || "Failed to delete");
    }
  } catch(e) {}
}

async function editMessagePrompt(msgId, oldContent) {
  const newText = prompt("Edit your message:", oldContent);
  if (newText === null || !newText.trim() || newText === oldContent) return;

  try {
    const encData = await encryptMessage(newText.trim(), activeReceiverId, activeGroupId);
    const formData = new FormData();
    formData.append('action', 'edit_message');
    formData.append('message_id', msgId);
    formData.append('ciphertext', encData.ciphertext);
    formData.append('iv', encData.iv);
    formData.append('csrf_token', document.getElementById('csrf_token').value);

    const res = await fetch('messages.php', { method: 'POST', body: formData });
    const data = await res.json();
    if (data.status === 'success') {
      showToast("Success", "Message Edited!");
      fetchAndDecryptMessages();
    } else {
      alert(data.message || "Failed to edit");
    }
  } catch(e) {}
}

async function promptClearChat() {
  if (!activeReceiverId && !activeGroupId) return;
  if (!confirm("Are you sure you want to clear this entire chat?")) return;

  const csrf = document.getElementById('csrf_token').value;
  const formData = new FormData();
  formData.append('action', 'clear_chat');
  if (activeGroupId) formData.append('group_id', activeGroupId);
  else formData.append('receiver_id', activeReceiverId);
  formData.append('csrf_token', csrf);

  try {
    const res = await fetch('messages.php', { method: 'POST', body: formData });
    const data = await res.json();
    if (data.status === 'success') {
      showToast("Success", "Chat Cleared!");
      
      const drop = document.getElementById('chatOptionsMenuDropdown');
      if (drop) drop.classList.add('hidden');
      
      const container = document.getElementById('messagesContainer');
      if (container) container.innerHTML = '';
      lastKnownMsgId = 0;
      
      fetchAndDecryptMessages();
      loadAcceptedFriends(true);
    } else {
      alert(data.message || "Failed to clear chat");
    }
  } catch(e) {
    alert("Clear chat request failed.");
  }
}

// ------------------- 🚀 WEBRTC HD CALLING ENGINE -------------------
let peerConnection = null;
let localStream = null;
let activeCallTargetId = null;
let ringtoneAudio = null;
let isMicMuted = false;
let isCamOff = false;
let callDurationTimer = null;
let callDurationSeconds = 0;
let iceCandidatesQueue = [];
let currentCallIsVideo = false;

const rtcConfig = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' }
  ]
};

async function getLocalMediaStream(isVideo) {
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: isVideo ? { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" } : false
    });
  } catch (err) {
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: isVideo ? true : false
      });
    } catch (err2) {
      return await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    }
  }
}

function setOpusHdBitrate(sdp) {
  return sdp.replace('a=mid:audio\r\n', 'a=mid:audio\r\nb=AS:510\r\n');
}

function startOutgoingRingLoop() {
  stopAllRingtones();
  ringtoneAudio = setInterval(() => {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(425, ctx.currentTime);
      gain.gain.setValueAtTime(0.18, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 1.2);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 1.2);
    } catch (e) {}
  }, 3000);
}

function startIncomingRingtoneLoop() {
  stopAllRingtones();
  ringtoneAudio = setInterval(() => {
    playIncomingChimeSound();
  }, 2200);
}

function stopAllRingtones() {
  if (ringtoneAudio) {
    clearInterval(ringtoneAudio);
    ringtoneAudio = null;
  }
}

function startCallTimer() {
  stopCallTimer();
  callDurationSeconds = 0;
  const timerDisplay = document.getElementById('callTimerDisplay');
  timerDisplay.classList.remove('hidden');
  timerDisplay.innerText = "00:00";
  
  callDurationTimer = setInterval(() => {
    callDurationSeconds++;
    const mins = String(Math.floor(callDurationSeconds / 60)).padStart(2, '0');
    const secs = String(callDurationSeconds % 60).padStart(2, '0');
    timerDisplay.innerText = `${mins}:${secs}`;
  }, 1000);
}

function stopCallTimer() {
  if (callDurationTimer) {
    clearInterval(callDurationTimer);
    callDurationTimer = null;
  }
}

// 📞 1. INITIATE CALL
async function startCall(isVideo = false) {
  if (!activeReceiverId) {
    showToast("Action Required", "Pehle kisi dost ki chat select karein!");
    return;
  }

  activeCallTargetId = activeReceiverId;
  currentCallIsVideo = isVideo;
  iceCandidatesQueue = [];

  const callerName = document.getElementById('chatHeaderTitle').innerText;
  const callerImg = document.getElementById('chatHeaderImg').src;

  document.getElementById('activeCallName').innerText = callerName;
  document.getElementById('activeCallImg').src = callerImg;
  document.getElementById('activeCallStatus').innerText = "Calling...";
  document.getElementById('callTimerDisplay').classList.add('hidden');

  document.getElementById('videoCallContainer').classList.toggle('hidden', !isVideo);
  document.getElementById('audioCallContainer').classList.toggle('hidden', isVideo);
  document.getElementById('activeCallOverlay').classList.remove('hidden');

  startOutgoingRingLoop();

  try {
    localStream = await getLocalMediaStream(isVideo);
    if (isVideo && localStream.getVideoTracks().length > 0) {
      document.getElementById('localVideoElement').srcObject = localStream;
    }

    peerConnection = new RTCPeerConnection(rtcConfig);
    localStream.getTracks().forEach(track => peerConnection.addTrack(track, localStream));

    peerConnection.ontrack = (event) => {
      if (isVideo && event.streams[0].getVideoTracks().length > 0) {
        const remoteVideo = document.getElementById('remoteVideoElement');
        remoteVideo.srcObject = event.streams[0];
        remoteVideo.play().catch(() => {});
      } else {
        const remoteAudio = document.getElementById('remoteAudioPlayer');
        remoteAudio.srcObject = event.streams[0];
        remoteAudio.play().catch(() => {});
      }
    };

    peerConnection.onicecandidate = (event) => {
      if (event.candidate && activeCallTargetId) {
        sendCallSignal(activeCallTargetId, 'ice', JSON.stringify(event.candidate));
      }
    };

    peerConnection.onconnectionstatechange = () => {
      if (peerConnection.connectionState === 'connected') {
        stopAllRingtones();
        document.getElementById('activeCallStatus').innerText = "Connected";
        startCallTimer();
      } else if (['disconnected', 'failed', 'closed'].includes(peerConnection.connectionState)) {
        hangUpCall();
      }
    };

    const offer = await peerConnection.createOffer();
    offer.sdp = setOpusHdBitrate(offer.sdp);
    await peerConnection.setLocalDescription(offer);

    await sendCallSignal(activeCallTargetId, 'offer', JSON.stringify({ sdp: offer, isVideo: isVideo }));
  } catch (err) {
    showToast("Error", "Microphone ya Camera permission nahi mili!");
    terminateCallState();
  }
}

// 📡 2. SIGNAL POLLING
let incomingOfferSignal = null;

async function pollCallSignals() {
  try {
    const res = await fetch('call_signal.php?action=get_signals');
    const signals = await res.json();

    for (const sig of signals) {
      if (sig.signal_type === 'offer') {
        if (peerConnection) {
          sendCallSignal(sig.caller_id, 'reject', '');
          continue;
        }

        const payload = JSON.parse(sig.signal_data);
        incomingOfferSignal = sig;
        currentCallIsVideo = !!payload.isVideo;

        document.getElementById('incomingCallerName').innerText = sig.fullname;
        document.getElementById('incomingCallerImg').src = sig.avatar ? sig.avatar : getWhatsAppDefaultAvatar();
        document.getElementById('incomingCallTypeLabel').innerHTML = payload.isVideo
          ? '<i data-lucide="video"></i> Incoming Video Call...'
          : '<i data-lucide="phone"></i> Incoming Voice Call...';

        document.getElementById('incomingCallModal').classList.remove('hidden');
        lucide.createIcons();
        startIncomingRingtoneLoop();

      } else if (sig.signal_type === 'answer' && peerConnection) {
        stopAllRingtones();
        const payload = JSON.parse(sig.signal_data);
        const remoteDesc = new RTCSessionDescription(payload.sdp || payload);
        await peerConnection.setRemoteDescription(remoteDesc);

        while (iceCandidatesQueue.length > 0) {
          const candidate = iceCandidatesQueue.shift();
          try { await peerConnection.addIceCandidate(new RTCIceCandidate(candidate)); } catch (e) {}
        }

        document.getElementById('activeCallStatus').innerText = "Connected";
        startCallTimer();

      } else if (sig.signal_type === 'ice') {
        const candidateData = JSON.parse(sig.signal_data);
        if (peerConnection && peerConnection.remoteDescription && peerConnection.remoteDescription.type) {
          try { await peerConnection.addIceCandidate(new RTCIceCandidate(candidateData)); } catch (e) {}
        } else {
          iceCandidatesQueue.push(candidateData);
        }

      } else if (sig.signal_type === 'reject') {
        stopAllRingtones();
        showToast("Call Info", "Call Declined");
        const tName = document.getElementById('chatHeaderTitle')?.innerText || 'User';
        const tImg = document.getElementById('chatHeaderImg')?.src || '';
        saveCallLog(activeCallTargetId, tName, tImg, currentCallIsVideo, 'outgoing', 'declined', '00:00');
        logCallToChat(activeCallTargetId, currentCallIsVideo, 'Declined');
        terminateCallState();

      } else if (sig.signal_type === 'end') {
        stopAllRingtones();
        showToast("Call Info", "Call Ended");
        const durStr = document.getElementById('callTimerDisplay')?.innerText || '00:00';
        const tName = document.getElementById('chatHeaderTitle')?.innerText || 'User';
        const tImg = document.getElementById('chatHeaderImg')?.src || '';
        saveCallLog(activeCallTargetId, tName, tImg, currentCallIsVideo, 'incoming', 'completed', durStr);
        logCallToChat(activeCallTargetId, currentCallIsVideo, durStr);
        terminateCallState();
      }
    }
  } catch (e) {}
}

// 📲 3. ACCEPT CALL
async function acceptIncomingCall() {
  if (!incomingOfferSignal) return;

  stopAllRingtones();
  document.getElementById('incomingCallModal').classList.add('hidden');

  const payload = JSON.parse(incomingOfferSignal.signal_data);
  const isVideo = !!payload.isVideo;
  activeCallTargetId = incomingOfferSignal.caller_id;
  currentCallIsVideo = isVideo;

  document.getElementById('activeCallName').innerText = incomingOfferSignal.fullname;
  document.getElementById('activeCallImg').src = incomingOfferSignal.avatar ? incomingOfferSignal.avatar : getWhatsAppDefaultAvatar();
  document.getElementById('activeCallStatus').innerText = "Connecting...";
  document.getElementById('callTimerDisplay').classList.add('hidden');

  document.getElementById('videoCallContainer').classList.toggle('hidden', !isVideo);
  document.getElementById('audioCallContainer').classList.toggle('hidden', isVideo);
  document.getElementById('activeCallOverlay').classList.remove('hidden');

  try {
    localStream = await getLocalMediaStream(isVideo);
    if (isVideo && localStream.getVideoTracks().length > 0) {
      document.getElementById('localVideoElement').srcObject = localStream;
    }

    peerConnection = new RTCPeerConnection(rtcConfig);
    localStream.getTracks().forEach(track => peerConnection.addTrack(track, localStream));

    peerConnection.ontrack = (event) => {
      if (isVideo && event.streams[0].getVideoTracks().length > 0) {
        const remoteVideo = document.getElementById('remoteVideoElement');
        remoteVideo.srcObject = event.streams[0];
        remoteVideo.play().catch(() => {});
      } else {
        const remoteAudio = document.getElementById('remoteAudioPlayer');
        remoteAudio.srcObject = event.streams[0];
        remoteAudio.play().catch(() => {});
      }
    };

    peerConnection.onicecandidate = (event) => {
      if (event.candidate && activeCallTargetId) {
        sendCallSignal(activeCallTargetId, 'ice', JSON.stringify(event.candidate));
      }
    };

    peerConnection.onconnectionstatechange = () => {
      if (peerConnection.connectionState === 'connected') {
        stopAllRingtones();
        document.getElementById('activeCallStatus').innerText = "Connected";
        startCallTimer();
      } else if (['disconnected', 'failed', 'closed'].includes(peerConnection.connectionState)) {
        hangUpCall();
      }
    };

    await peerConnection.setRemoteDescription(new RTCSessionDescription(payload.sdp));

    while (iceCandidatesQueue.length > 0) {
      const candidate = iceCandidatesQueue.shift();
      try { await peerConnection.addIceCandidate(new RTCIceCandidate(candidate)); } catch (e) {}
    }

    const answer = await peerConnection.createAnswer();
    answer.sdp = setOpusHdBitrate(answer.sdp);
    await peerConnection.setLocalDescription(answer);

    await sendCallSignal(activeCallTargetId, 'answer', JSON.stringify({ sdp: answer, isVideo: isVideo }));
    document.getElementById('activeCallStatus').innerText = "Connected";
    startCallTimer();
  } catch (e) {
    showToast("Error", "Microphone/Camera access failed!");
    rejectIncomingCall();
  }
}

// ❌ 4. REJECT
async function rejectIncomingCall() {
  stopAllRingtones();
  if (incomingOfferSignal) {
    await sendCallSignal(incomingOfferSignal.caller_id, 'reject', '');
    saveCallLog(incomingOfferSignal.caller_id, incomingOfferSignal.fullname, incomingOfferSignal.avatar, currentCallIsVideo, 'incoming', 'declined', '00:00');
    logCallToChat(incomingOfferSignal.caller_id, currentCallIsVideo, 'Declined');
  }
  document.getElementById('incomingCallModal').classList.add('hidden');
  incomingOfferSignal = null;
}

// 📴 5. HANG UP
async function hangUpCall() {
  stopAllRingtones();
  const durStr = document.getElementById('callTimerDisplay')?.innerText || '00:00';
  stopCallTimer();

  if (activeCallTargetId) {
    await sendCallSignal(activeCallTargetId, 'end', '');
    const tName = document.getElementById('chatHeaderTitle')?.innerText || 'User';
    const tImg = document.getElementById('chatHeaderImg')?.src || '';
    saveCallLog(activeCallTargetId, tName, tImg, currentCallIsVideo, 'outgoing', 'completed', durStr);
    logCallToChat(activeCallTargetId, currentCallIsVideo, durStr);
  }
  terminateCallState();
}

function terminateCallState() {
  stopAllRingtones();
  stopCallTimer();

  if (localStream) {
    localStream.getTracks().forEach(track => track.stop());
    localStream = null;
  }

  if (peerConnection) {
    peerConnection.close();
    peerConnection = null;
  }

  document.getElementById('activeCallOverlay').classList.add('hidden');
  document.getElementById('incomingCallModal').classList.add('hidden');
  document.getElementById('videoCallContainer').classList.add('hidden');

  activeCallTargetId = null;
  incomingOfferSignal = null;
  iceCandidatesQueue = [];
  isMicMuted = false;
  isCamOff = false;

  document.getElementById('muteMicBtn').classList.remove('active-mute');
  document.getElementById('toggleCamBtn').classList.remove('active-cam-off');
}

function toggleMuteCall() {
  if (localStream) {
    const audioTrack = localStream.getAudioTracks()[0];
    if (audioTrack) {
      isMicMuted = !isMicMuted;
      audioTrack.enabled = !isMicMuted;
      document.getElementById('muteMicBtn').classList.toggle('active-mute', isMicMuted);
      showToast("Call Info", isMicMuted ? "Mic Muted" : "Mic Unmuted");
    }
  }
}

function toggleVideoCamera() {
  if (localStream) {
    const videoTrack = localStream.getVideoTracks()[0];
    if (videoTrack) {
      isCamOff = !isCamOff;
      videoTrack.enabled = !isCamOff;
      document.getElementById('toggleCamBtn').classList.toggle('active-cam-off', isCamOff);
      showToast("Call Info", isCamOff ? "Camera Off" : "Camera On");
    }
  }
}

async function sendCallSignal(receiverId, type, data) {
  const formData = new FormData();
  formData.append('action', 'send_signal');
  formData.append('receiver_id', receiverId);
  formData.append('signal_type', type);
  formData.append('signal_data', data);
  await fetch('call_signal.php', { method: 'POST', body: formData });
}

// ------------------- PROFILE & UTILITIES -------------------
async function viewFriendProfile(userId) {
  try {
    const res = await fetch(`profile.php?action=get_profile&user_id=${userId}`);
    const result = await res.json();
    if (result.status === 'success') {
      const u = result.data;
      document.getElementById('viewProfileDP').src = u.avatar ? u.avatar : getWhatsAppDefaultAvatar();
      document.getElementById('viewProfileName').innerText = u.fullname;
      document.getElementById('viewProfileHandle').innerText = '@' + u.username;
      document.getElementById('viewProfileBio').innerText = u.bio || 'Available';
      document.getElementById('friendProfileModal').classList.remove('hidden');
      lucide.createIcons();
    }
  } catch (e) {}
}

async function loadUserProfile() {
  try {
    const res = await fetch('profile.php?action=get_profile');
    const result = await res.json();
    if (result.status === 'success' && result.data) {
      const u = result.data;
      document.getElementById('edit_fullname').value = u.fullname || '';
      document.getElementById('edit_username').value = '@' + (u.username || '');
      if (document.getElementById('edit_email')) {
        document.getElementById('edit_email').value = u.email || '';
      }
      document.getElementById('edit_bio').value = u.bio || '';
      document.getElementById('myProfileDP').src = u.avatar ? u.avatar : getWhatsAppDefaultAvatar();
    }
  } catch (err) {}
}

function openProfileModal() {
  loadUserProfile();
  const modal = document.getElementById('profileModal');
  if (modal) {
    modal.classList.remove('hidden');
    modal.style.display = 'flex';
  }
  if (window.lucide) lucide.createIcons();
}

function closeProfileModal() {
  const modal = document.getElementById('profileModal');
  if (modal) {
    modal.classList.add('hidden');
    modal.style.display = 'none';
  }
}

window.openProfileModal = openProfileModal;
window.closeProfileModal = closeProfileModal;

async function saveProfileDetails(e) {
  e.preventDefault();
  const csrf = document.getElementById('csrf_token').value;
  const fullname = document.getElementById('edit_fullname').value.trim();
  const bio = document.getElementById('edit_bio').value.trim();

  const formData = new FormData();
  formData.append('action', 'update_profile');
  formData.append('csrf_token', csrf);
  formData.append('fullname', fullname);
  formData.append('bio', bio);

  const res = await fetch('profile.php', { method: 'POST', body: formData });
  const data = await res.json();
  if (data.status === 'success') {
    showToast("Success", "Profile Updated!");
    closeProfileModal();
    loadAcceptedFriends();
  }
}

async function uploadProfileDP(fileInput) {
  if (!fileInput.files || !fileInput.files[0]) return;
  const csrf = document.getElementById('csrf_token').value;
  const formData = new FormData();
  formData.append('action', 'upload_dp');
  formData.append('csrf_token', csrf);
  formData.append('avatar_file', fileInput.files[0]);

  const res = await fetch('profile.php', { method: 'POST', body: formData });
  const data = await res.json();
  if (data.status === 'success') {
    document.getElementById('myProfileDP').src = data.avatar_url;
    showToast("Success", "DP Updated!");
    loadAcceptedFriends();
  }
  fileInput.value = '';
}

function handleChatHeaderClick() {
  if (activeGroupId) openGroupManageModal(activeGroupId);
  else if (activeReceiverId) viewFriendProfile(activeReceiverId);
}

function toggleMainEmojiPicker() { document.getElementById('mainEmojiPickerModal').classList.toggle('hidden'); }
function insertEmoji(emoji) {
  const input = document.getElementById('msgInput');
  input.value += emoji;
  input.focus();
  document.getElementById('sendBtn').classList.remove('hidden');
  document.getElementById('micBtn').classList.add('hidden');
}

function toggleChatOptionsMenu() { document.getElementById('chatOptionsMenuDropdown').classList.toggle('hidden'); }

function openMessageActionPopup(e, msgId, senderName, snippet, isOutgoing, decryptedContent, msgType) {
  e.stopPropagation();
  selectedMessageForAction = { id: msgId, sender: senderName, text: snippet, isOutgoing, content: decryptedContent, type: msgType };
  const menu = document.getElementById('messageActionPopup');
  const rect = e.currentTarget.getBoundingClientRect();
  menu.style.top = `${Math.min(rect.bottom + 6, window.innerHeight - 120)}px`;
  menu.style.left = `${Math.min(rect.left, window.innerWidth - 200)}px`;
  document.getElementById('popupEditBtn').style.display = (isOutgoing && msgType === 'text') ? 'flex' : 'none';
  document.getElementById('popupDeleteBtn').style.display = isOutgoing ? 'flex' : 'none';
  menu.classList.remove('hidden');
}

function handlePopupReply() {
  if (selectedMessageForAction) setReplyTarget(selectedMessageForAction.id, selectedMessageForAction.sender, selectedMessageForAction.text);
  document.getElementById('messageActionPopup').classList.add('hidden');
}

function handlePopupEdit() {
  if (selectedMessageForAction) editMessagePrompt(selectedMessageForAction.id, selectedMessageForAction.content);
  document.getElementById('messageActionPopup').classList.add('hidden');
}

function handlePopupDelete() {
  if (selectedMessageForAction) deleteMessageForEveryone(selectedMessageForAction.id);
  document.getElementById('messageActionPopup').classList.add('hidden');
}

function setReplyTarget(msgId, senderName, snippet) {
  activeReplyMessage = { id: msgId, sender: senderName, text: snippet };
  document.getElementById('replyBannerSender').innerText = `Replying to ${senderName}`;
  document.getElementById('replyBannerText').innerText = snippet;
  document.getElementById('activeReplyBanner').classList.remove('hidden');
  document.getElementById('msgInput').focus();
}

function cancelReply() {
  activeReplyMessage = null;
  document.getElementById('activeReplyBanner').classList.add('hidden');
}

let lastTapTime = 0;
function handleMessageDoubleTap(e, msgId) {
  const currentTime = new Date().getTime();
  if ((currentTime - lastTapTime) < 350 && (currentTime - lastTapTime) > 0) {
    targetReactionMsgId = msgId;
    const tray = document.getElementById('doubleTapEmojiTray');
    const rect = e.currentTarget.getBoundingClientRect();
    tray.style.top = `${rect.top - 55}px`;
    tray.style.left = `${Math.min(rect.left, window.innerWidth - 240)}px`;
    tray.classList.remove('hidden');
    e.stopPropagation();
  }
  lastTapTime = currentTime;
}

async function triggerDoubleTapReaction(emoji) {
  if (targetReactionMsgId) {
    await reactToMessage(targetReactionMsgId, emoji);
    document.getElementById('doubleTapEmojiTray').classList.add('hidden');
    targetReactionMsgId = null;
  }
}

async function openGroupManageModal(groupId) {
  document.getElementById('groupManageModal').classList.remove('hidden');
  try {
    const res = await fetch(`groups.php?action=get_group_info&group_id=${groupId}`);
    const result = await res.json();
    if (result.status === 'success') {
      const g = result.data;
      document.getElementById('groupManageTitle').innerText = g.name;
      document.getElementById('groupManageSubtitle').innerText = `${g.members.length} members`;
      document.getElementById('groupManageDP').src = g.avatar ? g.avatar : getWhatsAppDefaultAvatar();

      const isAdmin = g.my_role === 'admin';
      document.getElementById('groupDPEditBtn').classList.toggle('hidden', !isAdmin);
      document.getElementById('adminAddMemberSection').classList.toggle('hidden', !isAdmin);

      const memList = document.getElementById('groupMembersListView');
      memList.innerHTML = '';
      g.members.forEach(m => {
        const isSelf = m.id == document.getElementById('session_user_id').value;
        const kickBtn = (isAdmin && !isSelf && m.role !== 'admin') ? `<button class="btn-req reject" onclick="kickGroupMember(${g.id}, ${m.id})">Remove</button>` : '';
        const div = document.createElement('div');
        div.className = 'friend-picker-item name-only-picker';
        div.innerHTML = `<div class="picker-info" style="flex: 1;"><span class="picker-name">${escapeHtml(m.fullname)} ${m.role === 'admin' ? '<b style="color:#10b981; font-size:10px;">(Admin)</b>' : ''}</span><span class="picker-user">@${escapeHtml(m.username)}</span></div>${kickBtn}`;
        memList.appendChild(div);
      });
    }
  } catch (err) {}
}

function closeGroupManageModal() { document.getElementById('groupManageModal').classList.add('hidden'); }

async function uploadGroupDP(fileInput) {
  if (!fileInput.files || !fileInput.files[0] || !activeGroupId) return;
  const formData = new FormData();
  formData.append('action', 'update_group_dp');
  formData.append('group_id', activeGroupId);
  formData.append('group_dp_file', fileInput.files[0]);
  const res = await fetch('groups.php', { method: 'POST', body: formData });
  const data = await res.json();
  if (data.status === 'success') {
    document.getElementById('groupManageDP').src = data.avatar_url;
    document.getElementById('chatHeaderImg').src = data.avatar_url;
    showToast("Success", "Group DP Updated!");
    loadAcceptedFriends();
  }
  fileInput.value = '';
}

async function kickGroupMember(groupId, targetUserId) {
  if (!confirm("Remove member?")) return;
  const formData = new FormData();
  formData.append('action', 'kick_member');
  formData.append('group_id', groupId);
  formData.append('target_user_id', targetUserId);
  const res = await fetch('groups.php', { method: 'POST', body: formData });
  if ((await res.json()).status === 'success') { showToast("Success", "Removed!"); openGroupManageModal(groupId); loadAcceptedFriends(); }
}

async function openAddFriendsToGroupPicker() {
  document.getElementById('addFriendsToGroupModal').classList.remove('hidden');
  const container = document.getElementById('addMoreFriendsList');
  container.innerHTML = '<div class="loading-hint">Loading...</div>';
  try {
    const res = await fetch('friends.php?action=get_friends');
    const friends = await res.json();
    let html = '';
    friends.forEach(f => {
      html += `<label class="friend-picker-item name-only-picker"><input type="checkbox" name="add_more_group_members" value="${f.id}"><div class="picker-info"><span class="picker-name">${escapeHtml(f.fullname)}</span><span class="picker-user">@${escapeHtml(f.username)}</span></div></label>`;
    });
    container.innerHTML = html || '<div class="loading-hint">No friends found</div>';
  } catch (e) {}
}

async function submitAddFriendsToGroup() {
  const selectedIds = Array.from(document.querySelectorAll('input[name="add_more_group_members"]:checked')).map(cb => parseInt(cb.value));
  if (selectedIds.length === 0) { showToast("Action Required", "Select at least 1 friend!"); return; }
  const formData = new FormData();
  formData.append('action', 'add_members');
  formData.append('group_id', activeGroupId);
  formData.append('members', JSON.stringify(selectedIds));
  const res = await fetch('groups.php', { method: 'POST', body: formData });
  if ((await res.json()).status === 'success') {
    showToast("Success", "Added!");
    document.getElementById('addFriendsToGroupModal').classList.add('hidden');
    openGroupManageModal(activeGroupId);
    loadAcceptedFriends();
  }
}

async function openCreateGroupModal() {
  document.getElementById('createGroupModal').classList.remove('hidden');
  document.getElementById('new_group_name').value = '';
  document.getElementById('selectedFriendsCount').innerText = '0';
  const container = document.getElementById('groupFriendsList');
  container.innerHTML = '<div class="loading-hint">Loading...</div>';
  try {
    const res = await fetch('friends.php?action=get_friends');
    const friends = await res.json();
    let html = '';
    friends.forEach(f => {
      html += `<label class="friend-picker-item name-only-picker"><input type="checkbox" name="group_members_select" value="${f.id}" onchange="updateGroupSelectionCount()"><div class="picker-info"><span class="picker-name">${escapeHtml(f.fullname)}</span><span class="picker-user">@${escapeHtml(f.username)}</span></div></label>`;
    });
    container.innerHTML = html;
  } catch (err) {}
}

function closeCreateGroupModal() { document.getElementById('createGroupModal').classList.add('hidden'); }
function updateGroupSelectionCount() { document.getElementById('selectedFriendsCount').innerText = document.querySelectorAll('input[name="group_members_select"]:checked').length; }

async function handleCreateGroup(e) {
  e.preventDefault();
  const groupName = document.getElementById('new_group_name').value.trim();
  const selectedIds = Array.from(document.querySelectorAll('input[name="group_members_select"]:checked')).map(cb => parseInt(cb.value));
  if (selectedIds.length === 0) { showToast("Action Required", "Select at least 1 friend!"); return; }
  const formData = new FormData();
  formData.append('action', 'create_group');
  formData.append('csrf_token', document.getElementById('csrf_token').value);
  formData.append('group_name', groupName);
  formData.append('members', JSON.stringify(selectedIds));
  const res = await fetch('groups.php', { method: 'POST', body: formData });
  if ((await res.json()).status === 'success') { showToast("Success", "Group Created!"); closeCreateGroupModal(); loadAcceptedFriends(); }
}

function compressImage(file, maxWidth = 900, quality = 0.7) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = (event) => {
      const img = new Image();
      img.src = event.target.result;
      img.onload = () => {
        const elem = document.createElement('canvas');
        let width = img.width;
        let height = img.height;
        if (width > maxWidth) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        }
        elem.width = width;
        elem.height = height;
        const ctx = elem.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        resolve(elem.toDataURL('image/jpeg', quality));
      };
      img.onerror = (err) => reject(err);
    };
  });
}

// 🌟 Upgraded Toast Notification Function
function showToast(title, subtitle = "Please check your email inbox or spam folder.") {
  const t = document.getElementById('customToast');
  const titleEl = t.querySelector('.toast-title');
  const subEl = document.getElementById('toastMsg');
  
  if (titleEl) titleEl.innerText = title;
  if (subEl) subEl.innerText = subtitle;
  
  t.classList.add('show');
  if (window.lucide) lucide.createIcons();
  
  setTimeout(() => {
    t.classList.remove('show');
  }, 3500);
}

function switchViewTab(e, tab) {
  document.querySelectorAll('.nav-item').forEach(b => b.classList.remove('active'));
  e.currentTarget.classList.add('active');
  currentTab = tab;
  document.getElementById('chatsContainerView').classList.toggle('hidden', tab !== 'chats');
  document.getElementById('myFriendsContainerView').classList.toggle('hidden', tab !== 'my_friends');
  document.getElementById('contactsContainerView').classList.toggle('hidden', tab !== 'contacts');
  document.getElementById('callsContainerView').classList.toggle('hidden', tab !== 'calls');
  
  if (tab === 'chats') { 
    document.getElementById('panelHeaderTitle').innerText = 'Chats'; 
    loadAcceptedFriends(); 
  } else if (tab === 'my_friends') {
    document.getElementById('panelHeaderTitle').innerText = 'My Friends';
    loadMyFriendsList();
  } else if (tab === 'contacts') { 
    document.getElementById('panelHeaderTitle').innerText = 'Add Friends'; 
    loadUsersToExplore(document.getElementById('globalSearchInput').value); 
  } else if (tab === 'calls') { 
    document.getElementById('panelHeaderTitle').innerText = 'Call Logs'; 
    loadCallHistory(); 
  }
}

function handleSearch(val) {
  if (currentTab === 'contacts') {
    loadUsersToExplore(val);
  } else if (currentTab === 'chats') {
    const q = val.toLowerCase().trim();
    document.querySelectorAll('#acceptedFriendsList .chat-item').forEach(item => {
      const text = item.innerText.toLowerCase();
      item.style.display = text.includes(q) ? 'flex' : 'none';
    });
  } else if (currentTab === 'my_friends') {
    const q = val.toLowerCase().trim();
    document.querySelectorAll('#myFriendsList .chat-item').forEach(item => {
      const text = item.innerText.toLowerCase();
      item.style.display = text.includes(q) ? 'flex' : 'none';
    });
  }
}

// ------------------- 🪄 ADVANCED 6-DIGIT OTP BOX ENGINE -------------------
function setupOtpBoxListeners() {
  const container = document.getElementById('otpBoxContainer');
  if (!container) return;
  const inputs = container.querySelectorAll('.otp-digit-input');

  inputs.forEach((input, index) => {
    input.value = '';
    input.classList.remove('filled');

    input.addEventListener('input', (e) => {
      const val = e.target.value;
      if (val.length >= 1) {
        input.value = val.slice(-1);
        input.classList.add('filled');
        if (index < inputs.length - 1) inputs[index + 1].focus();
      } else {
        input.classList.remove('filled');
      }
    });

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Backspace') {
        if (!input.value && index > 0) {
          inputs[index - 1].focus();
          inputs[index - 1].value = '';
          inputs[index - 1].classList.remove('filled');
        } else {
          input.value = '';
          input.classList.remove('filled');
        }
      }
    });

    input.addEventListener('paste', (e) => {
      e.preventDefault();
      const pasteData = (e.clipboardData || window.clipboardData).getData('text').trim();
      if (/^\d{6}$/.test(pasteData)) {
        pasteData.split('').forEach((char, i) => {
          if (inputs[i]) {
            inputs[i].value = char;
            inputs[i].classList.add('filled');
          }
        });
        inputs[5].focus();
      }
    });
  });

  if (inputs.length > 0) inputs[0].focus();
}

function startResendTimer() {
  clearInterval(resendTimerInterval);
  resendCountdown = 60;
  const label = document.getElementById('resendCountdownLabel');
  const btn = document.getElementById('resendOtpBtn');
  
  if (btn) btn.classList.remove('active');
  if (label) label.innerHTML = `Resend in <b>${resendCountdown}s</b>`;

  resendTimerInterval = setInterval(() => {
    resendCountdown--;
    if (label) label.innerHTML = `Resend in <b>${resendCountdown}s</b>`;
    if (resendCountdown <= 0) {
      clearInterval(resendTimerInterval);
      if (label) label.innerText = "Didn't get code?";
      if (btn) btn.classList.add('active');
    }
  }, 1000);
}

async function resendSignupOtp() {
  if (resendCountdown > 0) return;
  showToast("Sending...", "Sending new OTP...");
  const formData = new FormData();
  formData.append('action', 'signup');
  formData.append('csrf_token', document.getElementById('csrf_token').value);
  formData.append('fullname', document.getElementById('sign_name').value.trim());
  formData.append('username', document.getElementById('sign_user').value.trim());
  formData.append('email', pendingSignupEmail);
  formData.append('password', document.getElementById('sign_pass').value);

  try {
    const res = await fetch('auth.php', { method: 'POST', body: formData });
    const data = await res.json();
    if (data.status === 'otp_sent') {
      showToast("OTP Sent!", "New verification code sent to your email.");
      startResendTimer();
      setupOtpBoxListeners();
    } else {
      alert(data.message);
    }
  } catch(e) {
    alert("Resend failed. Please check connection.");
  }
}

// ------------------- 🔒 AUTHENTICATION & PASSWORD RESET -------------------
async function handleAuth(e, type) {
  e.preventDefault();
  const formData = new FormData();
  formData.append('action', type);
  formData.append('csrf_token', document.getElementById('csrf_token').value);
  let pass = "";

  if (type === 'signup') {
    formData.append('fullname', document.getElementById('sign_name').value.trim());
    formData.append('username', document.getElementById('sign_user').value.trim());
    pendingSignupEmail = document.getElementById('sign_email').value.trim();
    formData.append('email', pendingSignupEmail);
    pass = document.getElementById('sign_pass').value;
    formData.append('password', pass);
  } else {
    formData.append('username', document.getElementById('login_user').value.trim());
    pass = document.getElementById('login_pass').value;
    formData.append('password', pass);
  }

  try {
    const res = await fetch('auth.php', { method: 'POST', body: formData });
    const data = await res.json();

    if (data.status === 'otp_sent') {
      showToast("OTP Sent Successfully!", "Please check your email inbox or spam folder.");
      toggleAuth('otp');
    } else if (data.status === 'success') {
      sessionStorage.setItem('tokie_vault_pass', pass);
      document.getElementById('authModal').classList.add('hidden');
      document.getElementById('session_user_id').value = data.user_id;
      showToast("Success", "Logged in!");
      loadAcceptedFriends();
      exitChatWindow();
    } else {
      alert(data.message);
    }
  } catch(err) {
    alert("Connection error. Kripya check karein ki server chal raha hai.");
  }
}

async function handleOtpVerification(e) {
  e.preventDefault();
  const inputs = document.querySelectorAll('#otpBoxContainer .otp-digit-input');
  let combinedOtp = '';
  inputs.forEach(inp => combinedOtp += inp.value.trim());

  if (combinedOtp.length !== 6) {
    const container = document.getElementById('otpBoxContainer');
    if (container) {
      container.classList.add('shake-error');
      setTimeout(() => container.classList.remove('shake-error'), 450);
    }
    showToast("Action Required", "Please enter complete 6 digits");
    return;
  }

  const pass = document.getElementById('sign_pass').value;
  const formData = new FormData();
  formData.append('action', 'verify_signup_otp');
  formData.append('csrf_token', document.getElementById('csrf_token').value);
  formData.append('email', pendingSignupEmail);
  formData.append('otp', combinedOtp);

  try {
    const res = await fetch('auth.php', { method: 'POST', body: formData });
    const data = await res.json();

    if (data.status === 'success') {
      clearInterval(resendTimerInterval);
      sessionStorage.setItem('tokie_vault_pass', pass);
      document.getElementById('authModal').classList.add('hidden');
      document.getElementById('session_user_id').value = data.user_id;
      showToast("Success", "Email Verified & Account Created!");
      loadAcceptedFriends();
      exitChatWindow();
    } else {
      const container = document.getElementById('otpBoxContainer');
      if (container) {
        container.classList.add('shake-error');
        setTimeout(() => container.classList.remove('shake-error'), 450);
      }
      alert(data.message);
    }
  } catch(err) {
    alert("Verification failed. Please check OTP.");
  }
}

async function handleForgotRequest(e) {
  e.preventDefault();
  pendingForgotEmail = document.getElementById('forgot_email').value.trim();
  const formData = new FormData();
  formData.append('action', 'forgot_password_request');
  formData.append('csrf_token', document.getElementById('csrf_token').value);
  formData.append('email', pendingForgotEmail);

  try {
    const res = await fetch('auth.php', { method: 'POST', body: formData });
    const data = await res.json();

    if (data.status === 'reset_otp_sent') {
      showToast("Reset OTP Sent!", "Please check your email for the reset code.");
      toggleAuth('forgot_submit');
    } else {
      alert(data.message);
    }
  } catch(err) {
    alert("Forgot password request failed.");
  }
}

async function handleForgotResetSubmit(e) {
  e.preventDefault();
  const otp = document.getElementById('reset_otp').value.trim();
  const newPass = document.getElementById('reset_new_password').value;

  const formData = new FormData();
  formData.append('action', 'reset_password_submit');
  formData.append('csrf_token', document.getElementById('csrf_token').value);
  formData.append('email', pendingForgotEmail);
  formData.append('otp', otp);
  formData.append('new_password', newPass);

  try {
    const res = await fetch('auth.php', { method: 'POST', body: formData });
    const data = await res.json();

    if (data.status === 'password_reset_success') {
      showToast("Success", data.message);
      toggleAuth('login');
    } else {
      alert(data.message);
    }
  } catch(err) {
    alert("Password reset failed.");
  }
}

function toggleAuth(mode) {
  const signupForm = document.getElementById('signupForm');
  const otpForm = document.getElementById('otpVerifyForm');
  const loginForm = document.getElementById('loginForm');
  const forgotReq = document.getElementById('forgotReqForm');
  const forgotSub = document.getElementById('forgotSubmitForm');

  if (signupForm) signupForm.classList.toggle('hidden', mode !== 'signup');
  if (otpForm) {
    otpForm.classList.toggle('hidden', mode !== 'otp');
    if (mode === 'otp') {
      const targetLabel = document.getElementById('otpTargetEmail');
      if (targetLabel) targetLabel.innerText = pendingSignupEmail;
      setTimeout(setupOtpBoxListeners, 100);
      startResendTimer();
    }
  }
  if (loginForm) loginForm.classList.toggle('hidden', mode !== 'login');
  if (forgotReq) forgotReq.classList.toggle('hidden', mode !== 'forgot_req');
  if (forgotSub) forgotSub.classList.toggle('hidden', mode !== 'forgot_submit');
  lucide.createIcons();
}

function openAuthModal() { document.getElementById('authModal').classList.add('hidden'); }
function handleEnter(e) { if (e.key === 'Enter') sendEncryptedMessage(); }
function escapeHtml(str) { return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }