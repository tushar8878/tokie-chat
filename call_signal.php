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
        CREATE TABLE IF NOT EXISTS call_signals (
            id INT AUTO_INCREMENT PRIMARY KEY,
            caller_id INT NOT NULL,
            receiver_id INT NOT NULL,
            signal_type VARCHAR(50) NOT NULL,
            signal_data LONGTEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB;

        CREATE TABLE IF NOT EXISTS call_logs (
            id INT AUTO_INCREMENT PRIMARY KEY,
            caller_id INT NOT NULL,
            receiver_id INT NOT NULL,
            call_type ENUM('audio', 'video') DEFAULT 'audio',
            status ENUM('completed', 'missed', 'rejected') DEFAULT 'completed',
            duration VARCHAR(20) DEFAULT '00:00',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB;
    ");
} catch (Exception $e) {}

if ($action === 'send_signal') {
    $receiver_id = (int)($_POST['receiver_id'] ?? 0);
    $signal_type = $_POST['signal_type'] ?? '';
    $signal_data = $_POST['signal_data'] ?? '';

    if ($receiver_id > 0 && !empty($signal_type)) {
        $stmt = $pdo->prepare("INSERT INTO call_signals (caller_id, receiver_id, signal_type, signal_data) VALUES (?, ?, ?, ?)");
        $stmt->execute([$user_id, $receiver_id, $signal_type, $signal_data]);

        if ($signal_type === 'offer') {
            $payload = json_decode($signal_data, true);
            $cType = (isset($payload['isVideo']) && $payload['isVideo']) ? 'video' : 'audio';
            $pdo->prepare("INSERT INTO call_logs (caller_id, receiver_id, call_type, status) VALUES (?, ?, ?, 'missed')")->execute([$user_id, $receiver_id, $cType]);
        } elseif ($signal_type === 'answer') {
            $pdo->prepare("UPDATE call_logs SET status = 'completed' WHERE caller_id = ? AND receiver_id = ? AND status = 'missed' ORDER BY id DESC LIMIT 1")->execute([$receiver_id, $user_id]);
        } elseif ($signal_type === 'reject') {
            $pdo->prepare("UPDATE call_logs SET status = 'rejected' WHERE caller_id = ? AND receiver_id = ? AND status = 'missed' ORDER BY id DESC LIMIT 1")->execute([$receiver_id, $user_id]);
        }

        echo json_encode(['status' => 'success']);
    } else {
        echo json_encode(['status' => 'error']);
    }
    exit;
}

if ($action === 'get_signals') {
    $stmt = $pdo->prepare("
        SELECT cs.id, cs.caller_id, cs.receiver_id, cs.signal_type, cs.signal_data, u.fullname, u.avatar 
        FROM call_signals cs
        JOIN users u ON u.id = cs.caller_id
        WHERE cs.receiver_id = ?
        ORDER BY cs.id ASC
    ");
    $stmt->execute([$user_id]);
    $signals = $stmt->fetchAll();

    if (!empty($signals)) {
        $ids = array_column($signals, 'id');
        $inQuery = implode(',', array_fill(0, count($ids), '?'));
        $pdo->prepare("DELETE FROM call_signals WHERE id IN ($inQuery)")->execute($ids);
    }

    echo json_encode($signals);
    exit;
}

if ($action === 'get_call_logs') {
    $stmt = $pdo->prepare("
        SELECT cl.id, cl.caller_id, cl.receiver_id, cl.call_type, cl.status, cl.duration, cl.created_at,
               u1.fullname as caller_name, u1.avatar as caller_avatar,
               u2.fullname as receiver_name, u2.avatar as receiver_avatar
        FROM call_logs cl
        JOIN users u1 ON u1.id = cl.caller_id
        JOIN users u2 ON u2.id = cl.receiver_id
        WHERE cl.caller_id = ? OR cl.receiver_id = ?
        ORDER BY cl.created_at DESC LIMIT 30
    ");
    $stmt->execute([$user_id, $user_id]);
    echo json_encode($stmt->fetchAll());
    exit;
}
?>