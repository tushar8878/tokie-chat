<?php
// Session Security Headers
ini_set('session.cookie_httponly', 1);
ini_set('session.use_only_cookies', 1);
ini_set('session.cookie_samesite', 'Strict');

if (session_status() === PHP_SESSION_NONE) {
    session_start();
}

// TiDB Cloud Cloud Database Configuration
$db_host = "gateway01.ap-southeast-1.prod.aws.tidbcloud.com";[cite: 3]
$db_port = 4000;[cite: 3]
$db_user = "2BHHErXk3Qy8kmL.root";[cite: 3]
$db_pass = "vQieikI9a7lAwEa5";[cite: 3]
$db_name = "sys";[cite: 3]

try {
    // TiDB Cloud requires SSL connection options for PDO
    $dsn = "mysql:host=$db_host;port=$db_port;dbname=$db_name;charset=utf8mb4";
    $pdo = new PDO($dsn, $db_user, $db_pass, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
        PDO::MYSQL_ATTR_SSL_VERIFY_SERVER_CERT => false,
    ]);
} catch (PDOException $e) {
    http_response_code(500);
    die(json_encode(['error' => 'Database connection failed. Check TiDB Cloud credentials.']));
}

// Generate CSRF Token
if (empty($_SESSION['csrf_token'])) {
    $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
}

// Define verify_csrf safely
if (!function_exists('verify_csrf')) {
    function verify_csrf($token) {
        if (empty($_SESSION['csrf_token']) || empty($token)) {
            return false;
        }
        return hash_equals($_SESSION['csrf_token'], $token);
    }
}

// Single Device Active Session Verification Function
if (!function_exists('check_single_session')) {
    function check_single_session($pdo) {
        if (isset($_SESSION['user_id']) && isset($_SESSION['active_token'])) {
            $stmt = $pdo->prepare("SELECT active_session_token FROM users WHERE id = ?");
            $stmt->execute([$_SESSION['user_id']]);
            $dbToken = $stmt->fetchColumn();

            // Agar DB me token change ho gaya hai (matlab nayi device se login ho chuka hai)
            if ($dbToken && $dbToken !== $_SESSION['active_token']) {
                session_unset();
                session_destroy();
                return false;
            }
        }
        return true;
    }
}
?>