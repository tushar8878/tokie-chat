<?php
require_once 'config.php';
header('Content-Type: application/json');

$action = $_POST['action'] ?? '';
$csrf = $_POST['csrf_token'] ?? '';

if (!verify_csrf($csrf)) {
    echo json_encode(['status' => 'error', 'message' => 'Security token invalid. Page refresh karein.']);
    exit;
}

// 📧 UNIVERSAL EMAIL OTP SENDER FUNCTION (Brevo API + Debug File Fallback)
function sendEmailOtpUniversal($toEmail, $toName, $otpCode, $purpose = 'Signup Verification') {
    $brevoApiKey = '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'; 
    $senderEmail = 'technotech433@gmail.com';

    $data = [
        'sender' => ['name' => 'Tokie Vault Security', 'email' => $senderEmail],
        'to' => [['email' => $toEmail, 'name' => $toName]],
        'subject' => "Tokie Vault - $purpose OTP: $otpCode",
        'htmlContent' => '
            <div style="font-family: Arial, sans-serif; background-color: #06090e; color: #fff; padding: 25px; border-radius: 12px; max-width: 450px; border: 1px solid #f5b041; margin: auto;">
                <h2 style="color: #f5b041; margin-bottom: 8px;">Tokie Vault Protection</h2>
                <p style="font-size: 14px; color: #cbd5e1;">Aapka <b>' . $purpose . '</b> OTP code niche diya gaya hai. Yeh code 10 minute tak valid hai:</p>
                <div style="font-size: 30px; font-weight: bold; letter-spacing: 6px; background: #162036; color: #f5b041; padding: 14px; text-align: center; border-radius: 8px; margin: 20px 0; border: 1px solid rgba(245, 176, 65, 0.3);">
                    ' . $otpCode . '
                </div>
                <p style="font-size: 11px; color: #94a3b8;">Agar aapne yeh request nahi ki, toh kripya is email ko ignore karein.</p>
            </div>
        '
    ];

    $ch = curl_init('https://api.brevo.com/v3/smtp/email');
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_POST, true);
    curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($data));
    curl_setopt($ch, CURLOPT_TIMEOUT, 6);
    curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, false);
    curl_setopt($ch, CURLOPT_SSL_VERIFYHOST, 0);
    curl_setopt($ch, CURLOPT_HTTPHEADER, [
        'accept: application/json',
        'api-key: ' . $brevoApiKey,
        'content-type: application/json'
    ]);
    
    $response = curl_exec($ch);
    $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    // 💡 LOCALHOST BACKUP: Chahe Brevo block kare ya allow, OTP hamesha is file me save ho jayega
    file_put_contents('latest_otp_debug.txt', "Email: $toEmail | OTP: $otpCode | Time: " . date('Y-m-d H:i:s'));

    return true;
}

$ip_address = $_SERVER['REMOTE_ADDR'] ?? '127.0.0.1';
$user_agent = $_SERVER['HTTP_USER_AGENT'] ?? 'Unknown';

try {
    // 1. SIGNUP STEP 1: SEND SIGNUP OTP
    if ($action === 'signup') {
        $fullname = trim($_POST['fullname'] ?? '');
        $username = trim($_POST['username'] ?? '');
        $email = filter_var(trim($_POST['email'] ?? ''), FILTER_VALIDATE_EMAIL);
        $password = $_POST['password'] ?? '';

        if (!$fullname || !$username || !$email || strlen($password) < 6) {
            echo json_encode(['status' => 'error', 'message' => 'Valid email aur kam se kam 6 character password dalein.']);
            exit;
        }

        $chk = $pdo->prepare("SELECT id, is_verified FROM users WHERE username = ? OR email = ?");
        $chk->execute([$username, $email]);
        $existing = $chk->fetch();

        if ($existing && $existing['is_verified'] == 1) {
            echo json_encode(['status' => 'error', 'message' => 'Yeh email ya username pehle se registered hai.']);
            exit;
        }

        $otp = str_pad(random_int(100000, 999999), 6, '0', STR_PAD_LEFT);
        $expiry = date('Y-m-d H:i:s', strtotime('+10 minutes'));
        $hashed_pass = password_hash($password, PASSWORD_BCRYPT);

        if ($existing && $existing['is_verified'] == 0) {
            $stmt = $pdo->prepare("UPDATE users SET fullname = ?, username = ?, email = ?, password_hash = ?, verification_otp = ?, otp_expiry = ?, ip_address = ?, user_agent = ? WHERE id = ?");
            $stmt->execute([$fullname, $username, $email, $hashed_pass, $otp, $expiry, $ip_address, $user_agent, $existing['id']]);
        } else {
            $stmt = $pdo->prepare("INSERT INTO users (fullname, username, email, password_hash, verification_otp, otp_expiry, is_verified, ip_address, user_agent) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)");
            $stmt->execute([$fullname, $username, $email, $hashed_pass, $otp, $expiry, $ip_address, $user_agent]);
        }

        sendEmailOtpUniversal($email, $fullname, $otp, 'Signup Verification');

        echo json_encode([
            'status' => 'otp_sent',
            'email' => $email,
            'message' => "Verification code bhej diya gaya hai!"
        ]);
        exit;
    }

    // 2. SIGNUP STEP 2: VERIFY SIGNUP OTP
    if ($action === 'verify_signup_otp') {
        $email = filter_var(trim($_POST['email'] ?? ''), FILTER_VALIDATE_EMAIL);
        $otp = trim($_POST['otp'] ?? '');

        $stmt = $pdo->prepare("SELECT id, otp_expiry FROM users WHERE email = ? AND verification_otp = ?");
        $stmt->execute([$email, $otp]);
        $user = $stmt->fetch();

        if (!$user) {
            echo json_encode(['status' => 'error', 'message' => 'Galat OTP code hai.']);
            exit;
        }

        if (strtotime($user['otp_expiry']) < time()) {
            echo json_encode(['status' => 'error', 'message' => 'OTP expire ho gaya hai. Dobara signup karein.']);
            exit;
        }

        $session_token = bin2hex(random_bytes(32));
        $pdo->prepare("UPDATE users SET is_verified = 1, verification_otp = NULL, otp_expiry = NULL, active_session_token = ?, last_login_ip = ? WHERE id = ?")
            ->execute([$session_token, $ip_address, $user['id']]);

        $_SESSION['user_id'] = $user['id'];
        $_SESSION['active_token'] = $session_token;

        echo json_encode(['status' => 'success', 'user_id' => $user['id'], 'message' => 'Account successfully verified!']);
        exit;
    }

    // 3. LOGIN (Supports Username OR Email)
    if ($action === 'login') {
        $identifier = trim($_POST['username'] ?? '');
        $password = $_POST['password'] ?? '';

        $stmt = $pdo->prepare("SELECT id, password_hash, is_verified FROM users WHERE username = ? OR email = ?");
        $stmt->execute([$identifier, $identifier]);
        $user = $stmt->fetch();

        if (!$user || !password_verify($password, $user['password_hash'])) {
            echo json_encode(['status' => 'error', 'message' => 'Username/Email ya Password galat hai.']);
            exit;
        }

        if ($user['is_verified'] == 0) {
            echo json_encode(['status' => 'error', 'message' => 'Email verified nahi hai. Kripya pehle email verify karein.']);
            exit;
        }

        $session_token = bin2hex(random_bytes(32));
        $pdo->prepare("UPDATE users SET active_session_token = ?, last_login_ip = ? WHERE id = ?")
            ->execute([$session_token, $ip_address, $user['id']]);

        $_SESSION['user_id'] = $user['id'];
        $_SESSION['active_token'] = $session_token;

        echo json_encode(['status' => 'success', 'user_id' => $user['id'], 'message' => 'Logged in!']);
        exit;
    }

    // 4. FORGOT PASSWORD STEP 1: SEND RESET OTP
    if ($action === 'forgot_password_request') {
        $email = filter_var(trim($_POST['email'] ?? ''), FILTER_VALIDATE_EMAIL);

        if (!$email) {
            echo json_encode(['status' => 'error', 'message' => 'Kripya sahi email address dalein.']);
            exit;
        }

        $stmt = $pdo->prepare("SELECT id, fullname, is_verified FROM users WHERE email = ?");
        $stmt->execute([$email]);
        $user = $stmt->fetch();

        if (!$user || $user['is_verified'] == 0) {
            echo json_encode(['status' => 'error', 'message' => 'Yeh email account registered/verified nahi hai.']);
            exit;
        }

        $otp = str_pad(random_int(100000, 999999), 6, '0', STR_PAD_LEFT);
        $expiry = date('Y-m-d H:i:s', strtotime('+10 minutes'));

        $pdo->prepare("UPDATE users SET reset_otp = ?, reset_otp_expiry = ? WHERE id = ?")->execute([$otp, $expiry, $user['id']]);

        sendEmailOtpUniversal($email, $user['fullname'], $otp, 'Password Reset');

        echo json_encode([
            'status' => 'reset_otp_sent', 
            'message' => "Password reset code bhej diya gaya hai!"
        ]);
        exit;
    }

    // 5. FORGOT PASSWORD STEP 2: VERIFY RESET OTP & CHANGE PASSWORD
    if ($action === 'reset_password_submit') {
        $email = filter_var(trim($_POST['email'] ?? ''), FILTER_VALIDATE_EMAIL);
        $otp = trim($_POST['otp'] ?? '');
        $new_pass = $_POST['new_password'] ?? '';

        if (!$email || !$otp || strlen($new_pass) < 6) {
            echo json_encode(['status' => 'error', 'message' => 'OTP aur kam se kam 6 character ka naya password dalein.']);
            exit;
        }

        $stmt = $pdo->prepare("SELECT id, reset_otp_expiry FROM users WHERE email = ? AND reset_otp = ?");
        $stmt->execute([$email, $otp]);
        $user = $stmt->fetch();

        if (!$user) {
            echo json_encode(['status' => 'error', 'message' => 'Galat Reset OTP enter kiya gaya hai.']);
            exit;
        }

        if (strtotime($user['reset_otp_expiry']) < time()) {
            echo json_encode(['status' => 'error', 'message' => 'Reset OTP expire ho chuka hai.']);
            exit;
        }

        $hashed_pass = password_hash($new_pass, PASSWORD_BCRYPT);
        $pdo->prepare("UPDATE users SET password_hash = ?, reset_otp = NULL, reset_otp_expiry = NULL WHERE id = ?")->execute([$hashed_pass, $user['id']]);

        echo json_encode(['status' => 'password_reset_success', 'message' => 'Password badal diya gaya hai! Ab naye password se login karein.']);
        exit;
    }
} catch (PDOException $e) {
    echo json_encode(['status' => 'error', 'message' => 'Database Error: ' . $e->getMessage()]);
    exit;
}
?>