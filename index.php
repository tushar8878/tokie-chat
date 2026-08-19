<?php 
require_once 'config.php';
if (isset($_SESSION['user_id']) && !check_single_session($pdo)) {
    header('Location: logout.php?reason=concurrent');
    exit;
}
?>
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Tokie - Encrypted Social Messenger</title>
  <link rel="stylesheet" href="style.css">
  <script src="https://unpkg.com/lucide@latest"></script>
</head>
<body>

  <audio id="remoteAudioPlayer" autoplay></audio>

  <div id="customToast" class="toast-popup">
    <div class="toast-icon"><i data-lucide="check"></i></div>
    <span id="toastMsg">Action Successful!</span>
  </div>

  <div id="msgNotifyBanner" class="incoming-notify-card hidden" onclick="handleNotifyClick()">
    <img id="notifySenderAvatar" src="" class="notify-avatar">
    <div class="notify-body">
      <div class="notify-header-row"><h5 id="notifySenderName">New Message</h5><span class="notify-tag">Just now</span></div>
      <p id="notifySnippet">Decrypted message...</p>
    </div>
  </div>

  <!-- Message Tap Action Popup Menu -->
  <div id="messageActionPopup" class="message-action-popup hidden">
    <div class="msg-action-item" onclick="handlePopupReply()"><i data-lucide="reply"></i> Reply</div>
    <div id="popupEditBtn" class="msg-action-item" onclick="handlePopupEdit()" style="display:none;"><i data-lucide="pencil"></i> Edit</div>
    <div id="popupDeleteBtn" class="msg-action-item danger" onclick="handlePopupDelete()" style="display:none;"><i data-lucide="trash-2"></i> Delete</div>
  </div>

  <!-- Double Tap Emoji Tray -->
  <div id="doubleTapEmojiTray" class="double-tap-emoji-popup hidden" onclick="event.stopPropagation()">
    <div class="emoji-grid">
      <span onclick="triggerDoubleTapReaction('❤️')">❤️</span>
      <span onclick="triggerDoubleTapReaction('😂')">😂</span>
      <span onclick="triggerDoubleTapReaction('👍')">👍</span>
      <span onclick="triggerDoubleTapReaction('🔥')">🔥</span>
      <span onclick="triggerDoubleTapReaction('😮')">😮</span>
      <span onclick="triggerDoubleTapReaction('🎉')">🎉</span>
    </div>
  </div>

  <!-- Main Chat Emoji Tray -->
  <div id="mainEmojiPickerModal" class="emoji-tray-popup hidden" onclick="event.stopPropagation()">
    <div class="emoji-tray-header">
      <span>Choose Emoji</span>
      <button class="icon-btn" onclick="toggleMainEmojiPicker()"><i data-lucide="x"></i></button>
    </div>
    <div class="emoji-grid-extended">
      <span onclick="insertEmoji('😀')">😀</span><span onclick="insertEmoji('😂')">😂</span><span onclick="insertEmoji('😍')">😍</span>
      <span onclick="insertEmoji('😎')">😎</span><span onclick="insertEmoji('🔥')">🔥</span><span onclick="insertEmoji('❤️')">❤️</span>
      <span onclick="insertEmoji('👍')">👍</span><span onclick="insertEmoji('🙌')">🙌</span><span onclick="insertEmoji('🎉')">🎉</span>
      <span onclick="insertEmoji('😮')">😮</span><span onclick="insertEmoji('😢')">😢</span><span onclick="insertEmoji('🤔')">🤔</span>
      <span onclick="insertEmoji('💯')">💯</span><span onclick="insertEmoji('✨')">✨</span><span onclick="insertEmoji('🙏')">🙏</span>
      <span onclick="insertEmoji('🚀')">🚀</span><span onclick="insertEmoji('🥳')">🥳</span><span onclick="insertEmoji('👏')">👏</span>
    </div>
  </div>

  <!-- Friend Profile Modal -->
  <div id="friendProfileModal" class="auth-overlay hidden">
    <div class="auth-card profile-card">
      <div class="profile-modal-header">
        <div class="brand-logo"><i data-lucide="user"></i><span>Contact Info</span></div>
        <button class="icon-btn" onclick="document.getElementById('friendProfileModal').classList.add('hidden')"><i data-lucide="x"></i></button>
      </div>
      <div class="profile-dp-container">
        <div class="dp-wrapper"><img id="viewProfileDP" src="" class="profile-large-dp"></div>
        <h3 id="viewProfileName" style="margin-top: 12px; font-size: 18px;">Full Name</h3>
        <p id="viewProfileHandle" class="auth-sub" style="color: var(--accent-gold);">@username</p>
      </div>
      <div class="input-group" style="background: var(--card-bg); padding: 12px; border-radius: var(--radius-sm);">
        <label style="color: var(--accent-gold);">About & Bio</label>
        <p id="viewProfileBio" style="font-size: 13px; color: #fff; margin-top: 4px;">Available</p>
      </div>
    </div>
  </div>

  <!-- Hidden Story Upload Input -->
  <input type="file" id="storyUploadInput" accept="image/*" class="hidden" onchange="previewStoryUpload(this)">

  <!-- Story Creator Modal -->
  <div id="storyCreatorModal" class="story-modal hidden">
    <div class="story-modal-content story-creator-box">
      <div class="story-modal-header">
        <h4>New Story</h4>
        <button class="icon-btn close-story" onclick="document.getElementById('storyCreatorModal').classList.add('hidden')"><i data-lucide="x"></i></button>
      </div>
      <div class="story-preview-container"><img id="storyPreviewImg" src="" class="story-preview-img"></div>
      <div class="story-caption-bar">
        <input type="text" id="storyCaptionInput" placeholder="Add a caption..." maxlength="150">
        <button class="send-btn" onclick="uploadStoryWithCaption()"><i data-lucide="send"></i></button>
      </div>
    </div>
  </div>

  <!-- Story Viewer Modal -->
  <div id="storyViewerModal" class="story-modal hidden" onclick="closeStoryViewer()">
    <div class="story-viewer-progress-bar" id="storyProgressBarContainer"></div>
    <div class="story-modal-content viewer-box" onclick="event.stopPropagation()">
      <div class="story-modal-header viewer-header">
        <img id="storyUserAvatar" src="" class="chat-avatar-sm">
        <div><h4 id="storyUserName">User</h4><span id="storyTime" class="subtext">Just now</span></div>
        <button class="icon-btn close-story" onclick="closeStoryViewer()"><i data-lucide="x"></i></button>
      </div>
      <div class="story-media-stage"><img id="storyDisplayImg" src="" class="story-display-img"></div>
      <p id="storyDisplayCaption" class="story-display-caption"></p>
    </div>
  </div>

  <!-- Group Manage Modal -->
  <div id="groupManageModal" class="auth-overlay hidden">
    <div class="auth-card group-manage-card">
      <div class="profile-modal-header">
        <div class="brand-logo"><i data-lucide="shield"></i><span>Group Management</span></div>
        <button class="icon-btn" onclick="closeGroupManageModal()"><i data-lucide="x"></i></button>
      </div>
      <div class="profile-dp-container">
        <div class="dp-wrapper">
          <img id="groupManageDP" src="" class="profile-large-dp">
          <button id="groupDPEditBtn" class="dp-change-badge hidden" onclick="document.getElementById('groupDPFileInput').click()"><i data-lucide="camera"></i></button>
        </div>
        <input type="file" id="groupDPFileInput" accept="image/*" class="hidden" onchange="uploadGroupDP(this)">
        <h3 id="groupManageTitle" style="margin-top: 8px;">Group Name</h3>
        <p id="groupManageSubtitle" class="auth-sub" style="margin: 2px 0 12px;">0 members</p>
      </div>
      <div id="adminAddMemberSection" class="admin-add-section hidden">
        <button type="button" class="btn-primary" onclick="openAddFriendsToGroupPicker()" style="padding: 8px 14px; font-size: 12px; margin-bottom: 12px;"><i data-lucide="user-plus" style="width: 14px; height: 14px; vertical-align: middle; margin-right: 4px;"></i> Add Friends</button>
      </div>
      <div class="input-group">
        <label>Group Members</label>
        <div id="groupMembersListView" class="friends-picker-list" style="max-height: 220px;"></div>
      </div>
    </div>
  </div>

  <!-- Add Friends To Existing Group Modal -->
  <div id="addFriendsToGroupModal" class="auth-overlay hidden">
    <div class="auth-card group-create-card">
      <div class="profile-modal-header">
        <div class="brand-logo"><i data-lucide="user-plus"></i><span>Add Friends to Group</span></div>
        <button class="icon-btn" onclick="document.getElementById('addFriendsToGroupModal').classList.add('hidden')"><i data-lucide="x"></i></button>
      </div>
      <div class="friends-picker-list" id="addMoreFriendsList" style="max-height: 200px; margin: 12px 0;"></div>
      <button type="button" class="btn-primary" onclick="submitAddFriendsToGroup()">Add Selected</button>
    </div>
  </div>

  <!-- Create Group Modal -->
  <div id="createGroupModal" class="auth-overlay hidden">
    <div class="auth-card group-create-card">
      <div class="profile-modal-header">
        <div class="brand-logo"><i data-lucide="users"></i><span>Create New Group</span></div>
        <button class="icon-btn" onclick="closeCreateGroupModal()"><i data-lucide="x"></i></button>
      </div>
      <form id="groupCreateForm" class="auth-form" onsubmit="handleCreateGroup(event)">
        <div class="input-group"><label>Group Name</label><div class="input-field"><i data-lucide="hash"></i><input type="text" id="new_group_name" placeholder="Group Name..." required></div></div>
        <div class="input-group"><label>Select Friends (<span id="selectedFriendsCount">0</span> selected)</label><div class="friends-picker-list" id="groupFriendsList"></div></div>
        <button type="submit" class="btn-primary">Create Encrypted Group</button>
      </form>
    </div>
  </div>

  <!-- Wallpaper Modal -->
  <div id="wallpaperModal" class="auth-overlay hidden">
    <div class="auth-card wallpaper-card">
      <div class="profile-modal-header">
        <div class="brand-logo"><i data-lucide="palette"></i><span>Chat Wallpaper Theme</span></div>
        <button class="icon-btn" onclick="closeWallpaperModal()"><i data-lucide="x"></i></button>
      </div>
      <p class="auth-sub">Select light, dark or pastel tones, or gallery photos.</p>
      <span class="wall-category-label">Light & Aesthetic Presets</span>
      <div class="wallpaper-grid">
        <div class="wall-preset-item light-card" onclick="setWallpaper('preset_sky_blue')" style="background: linear-gradient(135deg, #e0f2fe, #bae6fd); color: #0369a1;"><span>Sky Blue Soft</span></div>
        <div class="wall-preset-item light-card" onclick="setWallpaper('preset_cream')" style="background: linear-gradient(135deg, #fef3c7, #fde68a); color: #78350f;"><span>Warm Cream</span></div>
        <div class="wall-preset-item light-card" onclick="setWallpaper('preset_white_minimal')" style="background: linear-gradient(135deg, #ffffff, #f1f5f9); color: #334155;"><span>Pure White Silk</span></div>
        <div class="wall-preset-item light-card" onclick="setWallpaper('preset_lavender')" style="background: linear-gradient(135deg, #f3e8ff, #e9d5ff); color: #a855f7;"><span>Pastel Lavender</span></div>
        <div class="wall-preset-item light-card" onclick="setWallpaper('preset_mint')" style="background: linear-gradient(135deg, #ecfdf5, #d1fae5); color: #065f46;"><span>Mint Breeze</span></div>
        <div class="wall-preset-item light-card" onclick="setWallpaper('preset_peach')" style="background: linear-gradient(135deg, #fff1f2, #ffe4e6); color: #881337;"><span>Soft Peach</span></div>
      </div>
      <span class="wall-category-label" style="margin-top: 8px;">Dark Presets</span>
      <div class="wallpaper-grid">
        <div class="wall-preset-item" onclick="setWallpaper('preset_matrix')" style="background: radial-gradient(circle, #022c22, #06090e); color: #fff;"><span>Emerald Dark</span></div>
        <div class="wall-preset-item" onclick="setWallpaper('preset_nebula')" style="background: radial-gradient(circle, #2e1065, #06090e); color: #fff;"><span>Deep Nebula</span></div>
        <div class="wall-preset-item" onclick="setWallpaper('preset_space')" style="background: radial-gradient(circle, #0f172a, #020617); color: #fff;"><span>Cyber Dark</span></div>
      </div>
      <div class="custom-wall-upload-row">
        <input type="file" id="customWallInput" accept="image/*" class="hidden" onchange="uploadCustomWallpaper(this)">
        <button type="button" class="btn-primary" onclick="document.getElementById('customWallInput').click()" style="background: rgba(99, 102, 241, 0.2); border: 1px dashed #6366f1; color: #fff;"><i data-lucide="image" style="width: 16px; height: 16px; vertical-align: middle; margin-right: 6px;"></i> Choose Gallery Photo</button>
        <button type="button" class="btn-reset-wall" onclick="resetWallpaper()">Reset to Default</button>
      </div>
    </div>
  </div>

  <!-- Incoming Call Modal -->
  <div id="incomingCallModal" class="call-overlay hidden">
    <div class="call-card incoming-card">
      <div class="call-avatar-pulse"><img id="incomingCallerImg" src="" class="call-avatar"></div>
      <h3 id="incomingCallerName">Friend Name</h3>
      <p id="incomingCallTypeLabel" class="call-status-label"><i data-lucide="video"></i> Incoming Call...</p>
      <div class="call-actions-row">
        <button class="call-btn reject-btn" onclick="rejectIncomingCall()"><i data-lucide="phone-off"></i></button>
        <button class="call-btn accept-btn" onclick="acceptIncomingCall()"><i data-lucide="phone"></i></button>
      </div>
    </div>
  </div>

  <!-- Active Call Overlay -->
  <div id="activeCallOverlay" class="call-overlay hidden">
    <div id="videoCallContainer" class="video-container hidden">
      <video id="remoteVideoElement" autoplay playsinline class="remote-video"></video>
      <div class="local-video-pip"><video id="localVideoElement" autoplay playsinline muted class="local-video"></video></div>
    </div>
    <div id="audioCallContainer" class="call-card active-card">
      <div class="call-avatar-wrap call-avatar-pulse"><img id="activeCallImg" src="" class="call-avatar"></div>
      <h3 id="activeCallName">Friend Name</h3>
      <p id="activeCallStatus" class="call-status-label">Calling...</p>
      <div id="callTimerDisplay" class="call-timer hidden">00:00</div>
    </div>
    <div class="active-call-controls-bar">
      <button id="muteMicBtn" class="call-control-btn" onclick="toggleMuteCall()" title="Mute Mic"><i data-lucide="mic"></i></button>
      <button id="toggleCamBtn" class="call-control-btn" onclick="toggleVideoCamera()" title="Camera Off"><i data-lucide="video"></i></button>
      <button class="call-control-btn end-call-btn reject-btn" onclick="hangUpCall()" title="End Call"><i data-lucide="phone-off"></i></button>
    </div>
  </div>

  <!-- My Profile Modal -->
  <div id="profileModal" class="auth-overlay hidden">
    <div class="auth-card profile-card">
      <div class="profile-modal-header">
        <div class="brand-logo"><i data-lucide="user-cog"></i><span>My Profile</span></div>
        <button class="icon-btn" onclick="closeProfileModal()"><i data-lucide="x"></i></button>
      </div>
      <div class="profile-dp-container">
        <div class="dp-wrapper"><img id="myProfileDP" src="" class="profile-large-dp"><button class="dp-change-badge" onclick="document.getElementById('avatarUploadInput').click()"><i data-lucide="camera"></i></button></div>
        <input type="file" id="avatarUploadInput" accept="image/*" class="hidden" onchange="uploadProfileDP(this)">
      </div>
      <form id="profileEditForm" class="auth-form" onsubmit="saveProfileDetails(event)">
        <div class="input-group"><label>Full Name</label><div class="input-field"><i data-lucide="user"></i><input type="text" id="edit_fullname" required></div></div>
        <div class="input-group"><label>Username</label><div class="input-field read-only-field"><i data-lucide="at-sign"></i><input type="text" id="edit_username" readonly disabled></div></div>
        <div class="input-group"><label>Email</label><div class="input-field read-only-field"><i data-lucide="mail"></i><input type="email" id="edit_email" readonly disabled></div></div>
        <div class="input-group"><label>Bio</label><div class="input-field"><i data-lucide="smile"></i><input type="text" id="edit_bio"></div></div>
        <button type="submit" class="btn-primary">Save Profile</button>
        <a href="logout.php" class="btn-logout" style="text-align: center; display: block; margin-top: 10px;">Logout</a>
      </form>
    </div>
  </div>

  <!-- Dedicated Chat Attachments -->
  <input type="file" id="chatImageInput" accept="image/*" class="hidden" onchange="sendChatImage(this)">
  <input type="file" id="chatDocInput" accept=".pdf,.doc,.docx,.txt,.zip,.mp3,.wav" class="hidden" onchange="sendChatDocument(this)">

  <input type="hidden" id="csrf_token" value="<?php echo $_SESSION['csrf_token']; ?>">
  <input type="hidden" id="session_user_id" value="<?php echo $_SESSION['user_id'] ?? ''; ?>">

  <!-- 🔒 COMPLETE EMAIL & PASSWORD AUTH OVERLAY WITH FORGOT PASSWORD SYSTEM -->
  <div id="authModal" class="auth-overlay <?php echo isset($_SESSION['user_id']) ? 'hidden' : ''; ?>">
    <div class="auth-card">
      <div class="brand-logo"><i data-lucide="shield-check"></i><span>Tokie Vault</span></div>
      <p id="authSubtitle" class="auth-sub">Secure E2EE identity with Verified Email.</p>
      
      <!-- 1. SIGNUP FORM -->
      <form id="signupForm" class="auth-form" onsubmit="handleAuth(event, 'signup')">
        <div class="input-group"><label>Full Name</label><div class="input-field"><i data-lucide="user-check"></i><input type="text" id="sign_name" placeholder="John Doe" required></div></div>
        <div class="input-group"><label>Username</label><div class="input-field"><i data-lucide="at-sign"></i><input type="text" id="sign_user" placeholder="john_vault" required></div></div>
        <div class="input-group"><label>Valid Email (OTP will be sent)</label><div class="input-field"><i data-lucide="mail"></i><input type="email" id="sign_email" placeholder="name@example.com" required></div></div>
        <div class="input-group"><label>Password (min 6 characters)</label><div class="input-field"><i data-lucide="lock"></i><input type="password" id="sign_pass" required></div></div>
        <button type="submit" class="btn-primary">Send OTP Code</button>
        <p class="auth-switch">Already registered? <a href="#" onclick="toggleAuth('login')">Log In</a></p>
      </form>

      <!-- 2. ADVANCED 6-DIGIT SIGNUP OTP VERIFICATION FORM -->
      <form id="otpVerifyForm" class="auth-form hidden" onsubmit="handleOtpVerification(event)">
        <div class="email-sent-badge">
          <i data-lucide="mail-check" style="width: 15px; height: 15px;"></i>
          <span>Code sent to <b id="otpTargetEmail">your email</b></span>
        </div>
        
        <div class="input-group" style="text-align: center;">
          <label>Enter 6-Digit Security Code</label>
          <div class="otp-inputs-container" id="otpBoxContainer">
            <input type="text" class="otp-digit-input" maxlength="1" inputmode="numeric" pattern="[0-9]*" autofocus>
            <input type="text" class="otp-digit-input" maxlength="1" inputmode="numeric" pattern="[0-9]*">
            <input type="text" class="otp-digit-input" maxlength="1" inputmode="numeric" pattern="[0-9]*">
            <input type="text" class="otp-digit-input" maxlength="1" inputmode="numeric" pattern="[0-9]*">
            <input type="text" class="otp-digit-input" maxlength="1" inputmode="numeric" pattern="[0-9]*">
            <input type="text" class="otp-digit-input" maxlength="1" inputmode="numeric" pattern="[0-9]*">
          </div>
        </div>

        <div class="otp-resend-row">
          <span id="resendCountdownLabel">Resend in <b>60s</b></span>
          <button type="button" id="resendOtpBtn" class="btn-resend-otp" onclick="resendSignupOtp()">Resend Code</button>
        </div>

        <button type="submit" class="btn-primary" style="margin-top: 16px;">Verify & Unlock Vault</button>
        <p class="auth-switch"><a href="#" onclick="toggleAuth('signup')">Change Email / Back</a></p>
      </form>

      <!-- 3. LOGIN FORM -->
      <form id="loginForm" class="auth-form hidden" onsubmit="handleAuth(event, 'login')">
        <div class="input-group"><label>Username or Email</label><div class="input-field"><i data-lucide="user"></i><input type="text" id="login_user" placeholder="Username or email" required></div></div>
        <div class="input-group"><label>Password</label><div class="input-field"><i data-lucide="key-round"></i><input type="password" id="login_pass" required></div></div>
        <div style="text-align: right; margin-top: -6px;"><a href="#" onclick="toggleAuth('forgot_req')" style="font-size: 11px; color: var(--accent-gold); text-decoration: none; font-weight: 700;">Forgot Password?</a></div>
        <button type="submit" class="btn-primary">Login</button>
        <p class="auth-switch">New user? <a href="#" onclick="toggleAuth('signup')">Sign Up</a></p>
      </form>

      <!-- 4. FORGOT PASSWORD - REQUEST OTP -->
      <form id="forgotReqForm" class="auth-form hidden" onsubmit="handleForgotRequest(event)">
        <div class="input-group">
          <label>Enter Registered Email</label>
          <div class="input-field"><i data-lucide="mail"></i><input type="email" id="forgot_email" placeholder="name@example.com" required></div>
        </div>
        <button type="submit" class="btn-primary">Send Reset OTP</button>
        <p class="auth-switch"><a href="#" onclick="toggleAuth('login')">Back to Login</a></p>
      </form>

      <!-- 5. ADVANCED 6-DIGIT FORGOT PASSWORD RESET FORM -->
      <form id="forgotSubmitForm" class="auth-form hidden" onsubmit="handleForgotResetSubmit(event)">
        <div class="email-sent-badge">
          <i data-lucide="mail-check" style="width: 15px; height: 15px;"></i>
          <span>Reset code sent to <b id="forgotTargetEmail">your email</b></span>
        </div>

        <div class="input-group" style="text-align: center;">
          <label>Enter 6-Digit Reset OTP</label>
          <div class="otp-inputs-container" id="resetOtpBoxContainer">
            <input type="text" class="otp-digit-input reset-otp-input" maxlength="1" inputmode="numeric" pattern="[0-9]*" autofocus>
            <input type="text" class="otp-digit-input reset-otp-input" maxlength="1" inputmode="numeric" pattern="[0-9]*">
            <input type="text" class="otp-digit-input reset-otp-input" maxlength="1" inputmode="numeric" pattern="[0-9]*">
            <input type="text" class="otp-digit-input reset-otp-input" maxlength="1" inputmode="numeric" pattern="[0-9]*">
            <input type="text" class="otp-digit-input reset-otp-input" maxlength="1" inputmode="numeric" pattern="[0-9]*">
            <input type="text" class="otp-digit-input reset-otp-input" maxlength="1" inputmode="numeric" pattern="[0-9]*">
          </div>
        </div>

        <div class="otp-resend-row">
          <span id="resetCountdownLabel">Resend in <b>60s</b></span>
          <button type="button" id="resetResendOtpBtn" class="btn-resend-otp" onclick="resendForgotOtp()">Resend Code</button>
        </div>

        <div class="input-group" style="margin-top: 10px;">
          <label>New Password (min 6 chars)</label>
          <div class="input-field"><i data-lucide="lock"></i><input type="password" id="reset_new_password" required></div>
        </div>
        <button type="submit" class="btn-primary" style="margin-top: 14px;">Update Password</button>
        <p class="auth-switch"><a href="#" onclick="toggleAuth('login')">Cancel</a></p>
      </form>
    </div>
  </div>

  <!-- MAIN APP -->
  <div class="app-layout">
    <aside class="nav-rail">
      <div class="nav-brand"><i data-lucide="shield-check"></i><span>Tokie</span></div>
      <nav class="nav-links">
        <button class="nav-item active" onclick="switchViewTab(event, 'chats')"><i data-lucide="message-circle"></i><span>Chats</span></button>
        <button class="nav-item" onclick="switchViewTab(event, 'my_friends')"><i data-lucide="user-check"></i><span>My Friends</span></button>
        <button class="nav-item" onclick="openCreateGroupModal()"><i data-lucide="user-plus"></i><span>Group</span></button>
        <button class="nav-item" onclick="switchViewTab(event, 'contacts')"><i data-lucide="user-search"></i><span>Add Friends</span></button>
        <button class="nav-item" onclick="switchViewTab(event, 'calls')"><i data-lucide="phone-call"></i><span>Calls</span></button>
        <button class="nav-item" onclick="triggerStoryUpload()"><i data-lucide="camera"></i><span>Story</span></button>
        <button class="nav-item" onclick="openProfileModal()"><i data-lucide="user"></i><span>Profile</span></button>
      </nav>
      <div class="nav-footer"><a href="logout.php" class="nav-item" style="color:#ef4444;"><i data-lucide="log-out"></i><span>Exit</span></a></div>
    </aside>

    <section class="master-panel" id="masterPanel">
      <div class="panel-header">
        <h2 id="panelHeaderTitle">Chats</h2>
        <div class="panel-header-right">
          <span class="enc-badge"><i data-lucide="lock"></i> E2EE</span>
          
          <div class="dropdown-container">
            <button class="panel-dot-btn" onclick="toggleMasterPanelMenu(event)" title="Manage Chats"><i data-lucide="more-vertical"></i></button>
            <div id="masterPanelDropdown" class="dropdown-menu panel-drop hidden">
              <div class="dropdown-item panel-action" onclick="toggleChatSelectMode()"><i data-lucide="check-square"></i> Select Chats</div>
            </div>
          </div>
        </div>
      </div>

      <div id="chatSelectActionBar" class="chat-select-bar hidden">
        <div class="select-bar-info"><span id="selectedChatsCount">0 selected</span></div>
        <div class="select-bar-actions">
          <button class="btn-select-cancel" onclick="cancelChatSelectMode()">Cancel</button>
          <button class="btn-select-delete" onclick="deleteSelectedChats()"><i data-lucide="trash-2"></i> Remove</button>
        </div>
      </div>

      <div class="stories-tray" id="storiesTrayContainer">
        <div class="story-bubble add-story" onclick="triggerStoryUpload()"><div class="story-ring add-ring"><i data-lucide="plus"></i></div><span>Story</span></div>
      </div>
      <div class="search-box"><i data-lucide="search"></i><input type="text" id="globalSearchInput" placeholder="Search chats or find @username..." oninput="handleSearch(this.value)"></div>
      
      <div id="chatsContainerView"><div class="chat-list" id="acceptedFriendsList"></div></div>
      <div id="myFriendsContainerView" class="hidden"><div class="chat-list" id="myFriendsList"></div></div>
      <div id="contactsContainerView" class="hidden"><div class="chat-list" id="exploreUsersList"></div></div>
      <div id="callsContainerView" class="hidden"><div class="chat-list" id="callHistoryList"></div></div>
    </section>

    <!-- Chat Area -->
    <main class="chat-window" id="chatWindow">
      <div id="welcomePlaceholderScreen" class="welcome-dashboard">
        <div class="welcome-center-card">
          <div class="welcome-shield-wrap"><div class="welcome-shield-icon"><i data-lucide="shield-check"></i></div></div>
          <h2 class="welcome-title">Tokie Encrypted Messenger</h2>
          <p class="welcome-sub">Private, ultra-secure communication with zero logs. Send messages, share HD photos, and make encrypted audio/video calls.</p>
          
          <div class="welcome-features-grid">
            <div class="welcome-feat-item"><i data-lucide="lock"></i><span>256-bit AES-GCM</span></div>
            <div class="welcome-feat-item"><i data-lucide="video"></i><span>P2P HD Calling</span></div>
            <div class="welcome-feat-item"><i data-lucide="clock"></i><span>24h Stories</span></div>
            <div class="welcome-feat-item"><i data-lucide="sparkles"></i><span>Themes & Vault</span></div>
          </div>

          <div class="welcome-tip-box"><i data-lucide="info"></i><span>Select a conversation from the left or search <b>@username</b> in Friends to chat.</span></div>
          <div class="welcome-security-badge"><i data-lucide="lock" style="width: 12px; height: 12px;"></i><span>End-to-End Encrypted Communication</span></div>
        </div>
      </div>

      <header class="chat-navbar hidden" id="chatNavbar">
        <div class="chat-navbar-left">
          <button class="back-btn" onclick="exitChatWindow()"><i data-lucide="arrow-left"></i></button>
          <div class="chat-meta" onclick="handleChatHeaderClick()" style="cursor: pointer;">
            <img id="chatHeaderImg" src="" class="chat-avatar-sm">
            <div class="chat-meta-text">
              <h3 id="chatHeaderTitle">Friend Name</h3>
              <span class="subtext" id="chatHeaderSub"><i data-lucide="shield-check" class="small-shield"></i> Encrypted</span>
            </div>
          </div>
        </div>
        <div class="chat-actions">
          <button class="header-action-btn wall-action" onclick="openWallpaperModal()"><i data-lucide="palette"></i><span class="btn-label-desktop">Wallpaper</span></button>
          <button id="navVideoCallBtn" class="header-action-btn video-action" onclick="startCall(true)"><i data-lucide="video"></i><span class="btn-label-desktop">Video</span></button>
          <button id="navAudioCallBtn" class="header-action-btn call-action" onclick="startCall(false)"><i data-lucide="phone"></i><span class="btn-label-desktop">Audio</span></button>
          <div class="dropdown-container">
            <button class="header-action-btn dot-menu-btn" onclick="toggleChatOptionsMenu()"><i data-lucide="more-vertical"></i></button>
            <div id="chatOptionsMenuDropdown" class="dropdown-menu hidden">
              <div class="dropdown-item" onclick="promptClearChat()"><i data-lucide="trash-2"></i> Clear Chat</div>
            </div>
          </div>
        </div>
      </header>

      <div class="messages-container hidden" id="messagesContainer"></div>

      <div class="chat-input-wrapper hidden" id="chatInputWrapper">
        <div id="activeReplyBanner" class="reply-preview-banner hidden">
          <div class="reply-banner-content">
            <span id="replyBannerSender" class="reply-sender-name">Replying</span>
            <p id="replyBannerText" class="reply-snippet-text">Snippet...</p>
          </div>
          <button class="icon-btn close-reply-btn" onclick="cancelReply()"><i data-lucide="x"></i></button>
        </div>
        <div class="chat-input-bar">
          <button class="icon-btn" onclick="toggleMainEmojiPicker()" title="Emoji Tray"><i data-lucide="smile"></i></button>
          <button class="icon-btn" onclick="document.getElementById('chatImageInput').click()" title="Send Photo"><i data-lucide="image"></i></button>
          <button class="icon-btn" onclick="document.getElementById('chatDocInput').click()" title="Send File / Document"><i data-lucide="paperclip"></i></button>
          
          <div id="recordingIndicator" class="rec-bar hidden">
            <span class="rec-dot"></span>
            <span id="recordingTimer">Recording 0:00 / 0:15</span>
            <div class="rec-action-buttons">
              <button class="rec-btn-cancel" onclick="cancelVoiceRecording()" title="Cancel Recording"><i data-lucide="trash-2"></i></button>
              <button class="rec-btn-send" onclick="toggleVoiceRecording()" title="Send Voice Note"><i data-lucide="send"></i></button>
            </div>
          </div>
          
          <input type="text" id="msgInput" placeholder="Write message..." onkeypress="handleEnter(event)">
          <button id="micBtn" class="icon-btn mic-btn" onclick="toggleVoiceRecording()" title="Record Voice Note"><i data-lucide="mic"></i></button>
          <button id="sendBtn" class="send-btn hidden" onclick="sendEncryptedMessage()"><i data-lucide="send"></i></button>
        </div>
      </div>

    </main>
  </div>

  <script src="crypto-vault.js"></script>
</body>
</html>