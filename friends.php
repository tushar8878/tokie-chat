<?php
require_once 'config.php';
header('Content-Type: application/json');

if (!isset($_SESSION['user_id']) || !check_single_session($pdo)) {
    http_response_code(401);
    echo json_encode(['status' => 'logged_out', 'message' => 'Unauthorized']);
    exit;
}

$user_id = (int)$_SESSION['user_id'];
$action = $_POST['action'] ?? $_GET['action'] ?? '';

// 1. Search User ONLY by Exact Username (No Partial / No Half Names)
if ($action === 'search_users' || $action === 'search_exact_user') {
    $q = trim($_GET['q'] ?? '');
    $qClean = ltrim($q, '@');

    // Agar search box khali hai toh kuch nahi dikhana
    if (empty($qClean)) {
        echo json_encode([]);
        exit;
    }

    // Strict exact match only (case-insensitive)
    $stmt = $pdo->prepare("
        SELECT id, fullname, username, phone_number, bio, avatar 
        FROM users 
        WHERE LOWER(username) = LOWER(?) 
          AND id != ? 
        LIMIT 1
    ");
    $stmt->execute([$qClean, $user_id]);
    $users = $stmt->fetchAll();

    foreach ($users as &$u) {
        $relStmt = $pdo->prepare("
            SELECT sender_id, receiver_id, status 
            FROM friend_requests 
            WHERE (sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?)
        ");
        $relStmt->execute([$user_id, $u['id'], $u['id'], $user_id]);
        $rel = $relStmt->fetch();

        $relation = 'none';
        if ($rel) {
            if ($rel['status'] === 'accepted') {
                $relation = 'friends';
            } elseif ($rel['status'] === 'pending') {
                $relation = ($rel['sender_id'] == $user_id) ? 'sent' : 'received';
            }
        }
        $u['relation'] = $relation;
    }
    unset($u);

    echo json_encode($users);
    exit;
}

// 2. Send Friend Request
if ($action === 'send_request') {
    $receiver_id = (int)($_POST['receiver_id'] ?? 0);
    if ($receiver_id <= 0 || $receiver_id === $user_id) {
        echo json_encode(['status' => 'error', 'message' => 'Invalid user']);
        exit;
    }

    try {
        $stmt = $pdo->prepare("INSERT INTO friend_requests (sender_id, receiver_id, status, pending_msg_count) VALUES (?, ?, 'pending', 0) ON DUPLICATE KEY UPDATE status = status");
        $stmt->execute([$user_id, $receiver_id]);
        echo json_encode(['status' => 'success']);
    } catch (PDOException $e) {
        echo json_encode(['status' => 'error', 'message' => 'Request error']);
    }
    exit;
}

// 3. Accept / Reject Request
if ($action === 'respond_request') {
    $sender_id = (int)($_POST['sender_id'] ?? 0);
    $response = $_POST['response'] ?? '';

    if ($response === 'accepted') {
        $stmt = $pdo->prepare("UPDATE friend_requests SET status = 'accepted' WHERE (sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?)");
        $stmt->execute([$sender_id, $user_id, $user_id, $sender_id]);
        echo json_encode(['status' => 'success']);
    } else {
        $stmt = $pdo->prepare("DELETE FROM friend_requests WHERE (sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?)");
        $stmt->execute([$sender_id, $user_id, $user_id, $sender_id]);
        echo json_encode(['status' => 'success']);
    }
    exit;
}

// 4. Get Permanent Chats List (All active and historical chats)
if ($action === 'get_friends') {
    $stmt = $pdo->prepare("
        SELECT u.id, u.fullname, u.username, u.phone_number, u.bio, u.avatar,
               COALESCE(fr.status, 'none') as req_status, 
               COALESCE(fr.sender_id, 0) as req_sender_id,
               (SELECT COUNT(*) FROM encrypted_messages WHERE sender_id = u.id AND receiver_id = :uid1 AND is_read = 0 AND is_deleted = 0) as unread_count,
               (SELECT MAX(created_at) FROM encrypted_messages WHERE (sender_id = u.id AND receiver_id = :uid2) OR (sender_id = :uid3 AND receiver_id = u.id)) as last_msg_time,
               (SELECT msg_type FROM encrypted_messages WHERE (sender_id = u.id AND receiver_id = :uid4) OR (sender_id = :uid5 AND receiver_id = u.id) ORDER BY created_at DESC LIMIT 1) as last_msg_type
        FROM users u
        LEFT JOIN friend_requests fr ON ((fr.sender_id = u.id AND fr.receiver_id = :uid6) OR (fr.sender_id = :uid7 AND fr.receiver_id = u.id))
        WHERE u.id != :uid8
          AND (
            fr.status IN ('accepted', 'pending')
            OR EXISTS (SELECT 1 FROM encrypted_messages WHERE (sender_id = u.id AND receiver_id = :uid9) OR (sender_id = :uid10 AND receiver_id = u.id))
          )
        GROUP BY u.id
        ORDER BY (last_msg_time IS NULL) ASC, last_msg_time DESC, u.fullname ASC
    ");
    $stmt->execute([
        ':uid1' => $user_id,
        ':uid2' => $user_id,
        ':uid3' => $user_id,
        ':uid4' => $user_id,
        ':uid5' => $user_id,
        ':uid6' => $user_id,
        ':uid7' => $user_id,
        ':uid8' => $user_id,
        ':uid9' => $user_id,
        ':uid10' => $user_id
    ]);
    $friends = $stmt->fetchAll();
    echo json_encode($friends);
    exit;
}
?>