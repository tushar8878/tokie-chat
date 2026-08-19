<?php
require_once 'config.php';
header('Content-Type: application/json');

if (!isset($_SESSION['user_id']) || !check_single_session($pdo)) {
    http_response_code(401);
    echo json_encode(['status' => 'logged_out', 'message' => 'Session expired.']);
    exit;
}

$user_id = (int)$_SESSION['user_id'];
$action = $_POST['action'] ?? $_GET['action'] ?? '';

// 1. Send Message (Text / Image / Audio / Doc)
if ($_SERVER['REQUEST_METHOD'] === 'POST' && (empty($action) || $action === 'send_message')) {
    $csrf = $_POST['csrf_token'] ?? '';
    if (!verify_csrf($csrf)) {
        echo json_encode(['status' => 'error', 'message' => 'Security token expired.']);
        exit;
    }

    $receiver_id = isset($_POST['receiver_id']) && (int)$_POST['receiver_id'] > 0 ? (int)$_POST['receiver_id'] : null;
    $group_id = isset($_POST['group_id']) && (int)$_POST['group_id'] > 0 ? (int)$_POST['group_id'] : null;
    $reply_to_id = isset($_POST['reply_to_id']) && (int)$_POST['reply_to_id'] > 0 ? (int)$_POST['reply_to_id'] : null;
    $ciphertext = trim($_POST['ciphertext'] ?? '');
    $iv = trim($_POST['iv'] ?? '');
    $msg_type = in_array($_POST['msg_type'] ?? '', ['text', 'image', 'audio', 'doc']) ? $_POST['msg_type'] : 'text';

    if (empty($ciphertext) || empty($iv)) {
        echo json_encode(['status' => 'error', 'message' => 'Empty payload.']);
        exit;
    }

    if ($receiver_id) {
        $chk = $pdo->prepare("
            SELECT status, sender_id, pending_msg_count FROM friend_requests 
            WHERE (sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?)
        ");
        $chk->execute([$user_id, $receiver_id, $receiver_id, $user_id]);
        $req = $chk->fetch();

        if ($req && $req['status'] === 'pending') {
            if ($req['pending_msg_count'] >= 3) {
                echo json_encode(['status' => 'error', 'message' => 'Limit reached! Aap sirf 3 messages bhej sakte hain jab tak request accept na ho.']);
                exit;
            }
            $upd = $pdo->prepare("UPDATE friend_requests SET pending_msg_count = pending_msg_count + 1 WHERE (sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?)");
            $upd->execute([$user_id, $receiver_id, $receiver_id, $user_id]);
        }
    }

    try {
        $stmt = $pdo->prepare("INSERT INTO encrypted_messages (sender_id, receiver_id, group_id, reply_to_id, encrypted_payload, iv, msg_type) VALUES (?, ?, ?, ?, ?, ?, ?)");
        $stmt->execute([$user_id, $receiver_id, $group_id, $reply_to_id, $ciphertext, $iv, $msg_type]);
        echo json_encode(['status' => 'success', 'message_id' => $pdo->lastInsertId()]);
    } catch (PDOException $e) {
        echo json_encode(['status' => 'error', 'message' => 'Database save failed']);
    }
    exit;
}

// 2. React to Message
if ($action === 'react_message') {
    $csrf = $_POST['csrf_token'] ?? '';
    if (!verify_csrf($csrf)) { echo json_encode(['status' => 'error']); exit; }

    $msg_id = (int)($_POST['message_id'] ?? 0);
    $reaction = trim($_POST['reaction'] ?? '');

    try {
        $chk = $pdo->prepare("SELECT reaction FROM message_reactions WHERE message_id = ? AND user_id = ?");
        $chk->execute([$msg_id, $user_id]);
        $existing = $chk->fetchColumn();

        if ($existing === $reaction) {
            $pdo->prepare("DELETE FROM message_reactions WHERE message_id = ? AND user_id = ?")->execute([$msg_id, $user_id]);
        } else {
            $stmt = $pdo->prepare("INSERT INTO message_reactions (message_id, user_id, reaction) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE reaction = ?");
            $stmt->execute([$msg_id, $user_id, $reaction, $reaction]);
        }
        echo json_encode(['status' => 'success']);
    } catch (PDOException $e) { echo json_encode(['status' => 'error']); }
    exit;
}

// 3. Edit Message
if ($action === 'edit_message') {
    $csrf = $_POST['csrf_token'] ?? '';
    if (!verify_csrf($csrf)) { echo json_encode(['status' => 'error']); exit; }

    $msg_id = (int)($_POST['message_id'] ?? 0);
    $ciphertext = trim($_POST['ciphertext'] ?? '');
    $iv = trim($_POST['iv'] ?? '');

    try {
        $stmt = $pdo->prepare("UPDATE encrypted_messages SET encrypted_payload = ?, iv = ?, is_edited = 1 WHERE id = ? AND sender_id = ? AND is_deleted = 0");
        $stmt->execute([$ciphertext, $iv, $msg_id, $user_id]);
        echo json_encode(['status' => 'success']);
    } catch (PDOException $e) { echo json_encode(['status' => 'error']); }
    exit;
}

// 4. Delete Message for Everyone
if ($action === 'delete_message') {
    $csrf = $_POST['csrf_token'] ?? '';
    if (!verify_csrf($csrf)) { echo json_encode(['status' => 'error']); exit; }

    $msg_id = (int)($_POST['message_id'] ?? 0);
    try {
        $stmt = $pdo->prepare("UPDATE encrypted_messages SET is_deleted = 1, encrypted_payload = '', iv = '' WHERE id = ? AND sender_id = ?");
        $stmt->execute([$msg_id, $user_id]);
        echo json_encode(['status' => 'success']);
    } catch (PDOException $e) { echo json_encode(['status' => 'error']); }
    exit;
}

// 5. Clear Chat Handler (Supports both 'clear_chat' and 'clear_full_chat')
if ($action === 'clear_chat' || $action === 'clear_full_chat') {
    $csrf = $_POST['csrf_token'] ?? '';
    if (!verify_csrf($csrf)) { 
        echo json_encode(['status' => 'error', 'message' => 'CSRF verification failed']); 
        exit; 
    }

    $other_id = isset($_POST['receiver_id']) && (int)$_POST['receiver_id'] > 0 ? (int)$_POST['receiver_id'] : null;
    $group_id = isset($_POST['group_id']) && (int)$_POST['group_id'] > 0 ? (int)$_POST['group_id'] : null;

    try {
        if ($group_id) {
            // Group Chat Clear Record
            $pdo->exec("CREATE TABLE IF NOT EXISTS group_chat_clears (user_id INT, group_id INT, cleared_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, PRIMARY KEY(user_id, group_id)) ENGINE=InnoDB");
            $stmt = $pdo->prepare("INSERT INTO group_chat_clears (user_id, group_id, cleared_at) VALUES (?, ?, NOW()) ON DUPLICATE KEY UPDATE cleared_at = NOW()");
            $stmt->execute([$user_id, $group_id]);
        } elseif ($other_id) {
            // Direct Chat Clear Record
            $stmt = $pdo->prepare("INSERT INTO chat_clears (user_id, other_user_id, cleared_at) VALUES (?, ?, NOW()) ON DUPLICATE KEY UPDATE cleared_at = NOW()");
            $stmt->execute([$user_id, $other_id]);
        }
        echo json_encode(['status' => 'success']);
    } catch (PDOException $e) { 
        echo json_encode(['status' => 'error', 'message' => 'Database error: ' . $e->getMessage()]); 
    }
    exit;
}

// 6. Fetch Messages
if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    $other_id = isset($_GET['receiver_id']) && (int)$_GET['receiver_id'] > 0 ? (int)$_GET['receiver_id'] : null;
    $group_id = isset($_GET['group_id']) && (int)$_GET['group_id'] > 0 ? (int)$_GET['group_id'] : null;

    try {
        if ($group_id) {
            $clearStmt = $pdo->prepare("SELECT cleared_at FROM group_chat_clears WHERE user_id = ? AND group_id = ?");
            $clearStmt->execute([$user_id, $group_id]);
            $clearedAt = $clearStmt->fetchColumn();

            if ($clearedAt) {
                $stmt = $pdo->prepare("
                    SELECT m.id, m.sender_id, m.receiver_id, m.group_id, m.reply_to_id, m.encrypted_payload, m.iv, m.msg_type, m.is_read, m.is_edited, m.is_deleted, m.created_at, 
                           u.fullname as sender_name, u.avatar as sender_avatar,
                           (SELECT GROUP_CONCAT(CONCAT(reaction, ':', user_id)) FROM message_reactions WHERE message_id = m.id) as reactions_data
                    FROM encrypted_messages m
                    JOIN users u ON u.id = m.sender_id
                    WHERE m.group_id = ? AND m.created_at > ?
                    ORDER BY m.created_at ASC
                ");
                $stmt->execute([$group_id, $clearedAt]);
            } else {
                $stmt = $pdo->prepare("
                    SELECT m.id, m.sender_id, m.receiver_id, m.group_id, m.reply_to_id, m.encrypted_payload, m.iv, m.msg_type, m.is_read, m.is_edited, m.is_deleted, m.created_at, 
                           u.fullname as sender_name, u.avatar as sender_avatar,
                           (SELECT GROUP_CONCAT(CONCAT(reaction, ':', user_id)) FROM message_reactions WHERE message_id = m.id) as reactions_data
                    FROM encrypted_messages m
                    JOIN users u ON u.id = m.sender_id
                    WHERE m.group_id = ?
                    ORDER BY m.created_at ASC
                ");
                $stmt->execute([$group_id]);
            }
        } else {
            $markRead = $pdo->prepare("UPDATE encrypted_messages SET is_read = 1 WHERE sender_id = ? AND receiver_id = ? AND is_read = 0 AND is_deleted = 0");
            $markRead->execute([$other_id, $user_id]);

            $clearStmt = $pdo->prepare("SELECT cleared_at FROM chat_clears WHERE user_id = ? AND other_user_id = ?");
            $clearStmt->execute([$user_id, $other_id]);
            $clearedAt = $clearStmt->fetchColumn();

            if ($clearedAt) {
                $stmt = $pdo->prepare("
                    SELECT m.id, m.sender_id, m.receiver_id, m.group_id, m.reply_to_id, m.encrypted_payload, m.iv, m.msg_type, m.is_read, m.is_edited, m.is_deleted, m.created_at,
                           (SELECT GROUP_CONCAT(CONCAT(reaction, ':', user_id)) FROM message_reactions WHERE message_id = m.id) as reactions_data
                    FROM encrypted_messages m
                    WHERE ((m.sender_id = ? AND m.receiver_id = ?) OR (m.sender_id = ? AND m.receiver_id = ?))
                      AND m.created_at > ?
                    ORDER BY m.created_at ASC
                ");
                $stmt->execute([$user_id, $other_id, $other_id, $user_id, $clearedAt]);
            } else {
                $stmt = $pdo->prepare("
                    SELECT m.id, m.sender_id, m.receiver_id, m.group_id, m.reply_to_id, m.encrypted_payload, m.iv, m.msg_type, m.is_read, m.is_edited, m.is_deleted, m.created_at,
                           (SELECT GROUP_CONCAT(CONCAT(reaction, ':', user_id)) FROM message_reactions WHERE message_id = m.id) as reactions_data
                    FROM encrypted_messages m
                    WHERE (m.sender_id = ? AND m.receiver_id = ?) OR (m.sender_id = ? AND m.receiver_id = ?)
                    ORDER BY m.created_at ASC
                ");
                $stmt->execute([$user_id, $other_id, $other_id, $user_id]);
            }
        }

        echo json_encode($stmt->fetchAll());
    } catch (PDOException $e) {
        echo json_encode([]);
    }
    exit;
}
?>