<?php
require_once 'config.php';

// Agar user logged in hai to database se active session token null kar dein
if (isset($_SESSION['user_id'])) {
    try {
        $stmt = $pdo->prepare("UPDATE users SET active_session_token = NULL WHERE id = ?");
        $stmt->execute([$_SESSION['user_id']]);
    } catch (PDOException $e) {
        // Continue logout
    }
}

// Destroy all session data
$_SESSION = [];
if (ini_get("session.use_cookies")) {
    $params = session_get_cookie_params();
    setcookie(session_name(), '', time() - 42000,
        $params["path"], $params["domain"],
        $params["secure"], $params["httponly"]
    );
}
session_destroy();
?>
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Logged Out - Tokie</title>
  <link rel="stylesheet" href="style.css">
  <script src="https://unpkg.com/lucide@latest"></script>
</head>
<body style="display: flex; align-items: center; justify-content: center;">

  <div class="auth-card" style="margin: auto;">
    <div class="brand-logo" style="margin-bottom: 12px;">
      <i data-lucide="shield-check"></i>
      <span>Tokie Vault</span>
    </div>
    
    <div style="background: rgba(239, 68, 68, 0.1); border: 1px solid #ef4444; border-radius: 50%; width: 56px; height: 56px; display: flex; align-items: center; justify-content: center; margin: 16px auto; color: #ef4444;">
      <i data-lucide="log-out" style="width: 26px; height: 26px;"></i>
    </div>

    <h3 style="margin-bottom: 6px;">You have been Logged Out</h3>
    <p class="auth-sub" id="logoutReasonText" style="margin-bottom: 20px;">Your session is safely terminated.</p>

    <a href="index.php" class="btn-primary" style="display: block; text-decoration: none; text-align: center; color: #000;">
      Log In Again
    </a>
  </div>

  <script>
    lucide.createIcons();
    // Flush client-side encryption memory keys completely
    sessionStorage.removeItem('tokie_vault_pass');
    sessionStorage.clear();

    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('reason') === 'concurrent') {
      document.getElementById('logoutReasonText').innerHTML = '<b style="color: #ef4444;">Warning:</b> Account was logged in from another device/browser. Only 1 device is allowed.';
    }
  </script>
</body>
</html>