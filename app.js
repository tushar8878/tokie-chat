// Initialize Icons
document.addEventListener('DOMContentLoaded', () => {
  lucide.createIcons();
});

// Switch Between Login and Signup
function toggleAuthMode(mode) {
  const loginForm = document.getElementById('loginForm');
  const signupForm = document.getElementById('signupForm');
  const sub = document.getElementById('authSubtitle');

  if (mode === 'signup') {
    loginForm.classList.add('hidden');
    signupForm.classList.remove('hidden');
    sub.innerText = 'Create your unique Tokie handle.';
  } else {
    signupForm.classList.add('hidden');
    loginForm.classList.remove('hidden');
    sub.innerText = 'Log in to your private circle.';
  }
  lucide.createIcons();
}

function openAuthModal() {
  document.getElementById('authModal').classList.remove('hidden');
}

function handleAuth() {
  document.getElementById('authModal').classList.add('hidden');
}

// Open Specific Chat Thread
function openChatView(title, subtitle, imgUrl) {
  document.getElementById('chatHeaderTitle').innerText = title;
  document.getElementById('chatHeaderSub').innerText = subtitle;
  document.getElementById('chatHeaderImg').src = imgUrl;

  document.getElementById('detailsHeroTitle').innerText = title;
  document.getElementById('detailsHeroImg').src = imgUrl;

  // Mobile viewport trigger
  if (window.innerWidth <= 768) {
    document.getElementById('masterPanel').style.display = 'none';
    document.getElementById('chatWindow').style.display = 'flex';
  }
}

// Mobile Back to Chat List
function closeChatView() {
  document.getElementById('masterPanel').style.display = 'flex';
  document.getElementById('chatWindow').style.display = 'none';
}

// Details Side Panel
function toggleDetails() {
  const panel = document.getElementById('detailsPanel');
  panel.classList.toggle('open');
}

// Dynamic Message Sending
function sendMessage() {
  const input = document.getElementById('msgInput');
  const text = input.value.trim();
  if (!text) return;

  const container = document.getElementById('messagesContainer');
  const now = new Date();
  const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  const msgDiv = document.createElement('div');
  msgDiv.className = 'msg-group outgoing';
  msgDiv.innerHTML = `
    <div class="bubble">
      ${escapeHtml(text)}
      <span class="msg-time">${timeStr} <i data-lucide="check" class="read-receipt"></i></span>
    </div>
  `;

  container.appendChild(msgDiv);
  input.value = '';
  lucide.createIcons();
  container.scrollTop = container.scrollHeight;
}

function handleKeyPress(e) {
  if (e.key === 'Enter') {
    sendMessage();
  }
}

function switchTab(tabName) {
  document.querySelectorAll('.nav-item').forEach(btn => btn.classList.remove('active'));
  event.currentTarget.classList.add('active');
  document.querySelector('.panel-header h2').innerText = tabName.charAt(0).toUpperCase() + tabName.slice(1);
}

function escapeHtml(string) {
  return String(string).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}