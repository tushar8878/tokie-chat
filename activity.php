<?php
require_once 'config.php';
header('Content-Type: application/json');

if (!isset($_SESSION['user_id']) || !check_single_session($pdo)) {
    http_response_code(401);
    echo json_encode(['status' => 'logged_out']);
    exit;
}

$user_id = (int)$_SESSION['user_id'];
$action = $_POST['action'] ?? $_GET['action'] ?? '';

try {
    $pdo->exec("
        CREATE TABLE IF NOT EXISTS user_activity (
            user_id INT PRIMARY KEY,
            last_active TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            typing_to INT DEFAULT 0,
            typing_timestamp INT DEFAULT 0
        ) ENGINE=InnoDB;
    ");
} catch (Exception $e) {}

// 1. Heartbeat & Typing Update
if ($action === 'ping') {
    $typing_to = (int)($_POST['typing_to'] ?? 0);
    $now = time();
    
    $stmt = $pdo->prepare("
        INSERT INTO user_activity (user_id, last_active, typing_to, typing_timestamp) 
        VALUES (?, NOW(), ?, ?) 
        ON DUPLICATE KEY UPDATE 
            last_active = NOW(), 
            typing_to = VALUES(typing_to), 
            typing_timestamp = VALUES(typing_timestamp)
    ");
    $stmt->execute([$user_id, $typing_to, $now]);
    
    echo json_encode(['status' => 'success']);
    exit;
}

// 2. Get Target User Status
if ($action === 'get_status') {
    $target_id = (int)($_GET['target_id'] ?? 0);
    if ($target_id <= 0) {
        echo json_encode(['status' => 'offline', 'last_seen' => 'Offline']);
        exit;
    }
    
    $stmt = $pdo->prepare("
        SELECT last_active, typing_to, typing_timestamp,
               TIMESTAMPDIFF(SECOND, last_active, NOW()) as seconds_ago 
        FROM user_activity 
        WHERE user_id = ?
    ");
    $stmt->execute([$target_id]);
    $res = $stmt->fetch();
    
    if (!$res) {
        echo json_encode(['online' => false, 'typing' => false, 'text' => 'Offline']);
        exit;
    }
    
    $isOnline = ($res['seconds_ago'] !== null && $res['seconds_ago'] <= 10);
    $isTyping = ($res['typing_to'] == $user_id && (time() - $res['typing_timestamp']) <= 4);
    
    $lastSeenText = 'Offline';
    if ($isTyping) {
        $lastSeenText = 'typing...';
    } elseif ($isOnline) {
        $lastSeenText = 'Online';
    } else {
        $lastSeenText = 'Last seen ' . date('h:i A', strtotime($res['last_active']));
    }
    
    echo json_encode([
        'online' => $isOnline,
        'typing' => $isTyping,
        'text' => $lastSeenText
    ]);
    exit;
}
?>