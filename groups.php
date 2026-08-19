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

if ($action === 'create_group') {
    $csrf = $_POST['csrf_token'] ?? '';
    if (!verify_csrf($csrf)) {
        echo json_encode(['status' => 'error', 'message' => 'Security token expired']);
        exit;
    }

    $group_name = htmlspecialchars(trim($_POST['group_name'] ?? ''), ENT_QUOTES, 'UTF-8');
    $member_ids = json_decode($_POST['members'] ?? '[]', true);

    if (empty($group_name) || empty($member_ids)) {
        echo json_encode(['status' => 'error', 'message' => 'Invalid group parameters']);
        exit;
    }

    try {
        $pdo->beginTransaction();
        $stmt = $pdo->prepare("INSERT INTO chat_groups (name, created_by) VALUES (?, ?)");
        $stmt->execute([$group_name, $user_id]);
        $group_id = $pdo->lastInsertId();

        $pdo->prepare("INSERT INTO group_members (group_id, user_id, role) VALUES (?, ?, 'admin')")->execute([$group_id, $user_id]);

        $insMember = $pdo->prepare("INSERT INTO group_members (group_id, user_id, role) VALUES (?, ?, 'member')");
        foreach ($member_ids as $m_id) {
            $insMember->execute([$group_id, (int)$m_id]);
        }

        $pdo->commit();
        echo json_encode(['status' => 'success', 'group_id' => $group_id]);
    } catch (PDOException $e) {
        $pdo->rollBack();
        echo json_encode(['status' => 'error', 'message' => 'Failed']);
    }
    exit;
}

if ($action === 'get_my_groups') {
    $stmt = $pdo->prepare("
        SELECT g.id, g.name, g.avatar, g.created_by, gm.role,
               (SELECT COUNT(*) FROM group_members WHERE group_id = g.id) as member_count,
               (SELECT MAX(created_at) FROM encrypted_messages WHERE group_id = g.id) as last_msg_time
        FROM chat_groups g
        JOIN group_members gm ON gm.group_id = g.id
        WHERE gm.user_id = ?
        ORDER BY (last_msg_time IS NULL) ASC, last_msg_time DESC, g.name ASC
    ");
    $stmt->execute([$user_id]);
    echo json_encode($stmt->fetchAll());
    exit;
}

if ($action === 'get_group_info') {
    $group_id = (int)($_GET['group_id'] ?? 0);
    $stmt = $pdo->prepare("SELECT g.id, g.name, g.avatar, g.created_by, (SELECT role FROM group_members WHERE group_id = g.id AND user_id = ?) as my_role FROM chat_groups g WHERE g.id = ?");
    $stmt->execute([$user_id, $group_id]);
    $group = $stmt->fetch();

    if ($group) {
        $memStmt = $pdo->prepare("SELECT u.id, u.fullname, u.username, u.avatar, gm.role FROM group_members gm JOIN users u ON u.id = gm.user_id WHERE gm.group_id = ?");
        $memStmt->execute([$group_id]);
        $group['members'] = $memStmt->fetchAll();
        echo json_encode(['status' => 'success', 'data' => $group]);
    } else {
        echo json_encode(['status' => 'error']);
    }
    exit;
}

if ($action === 'update_group_dp') {
    $group_id = (int)($_POST['group_id'] ?? 0);
    if (isset($_FILES['group_dp_file'])) {
        $file = $_FILES['group_dp_file'];
        $ext = strtolower(pathinfo($file['name'], PATHINFO_EXTENSION));
        $targetPath = 'uploads/avatars/grp_' . $group_id . '_' . time() . '.' . $ext;
        if (move_uploaded_file($file['tmp_name'], $targetPath)) {
            $pdo->prepare("UPDATE chat_groups SET avatar = ? WHERE id = ?")->execute([$targetPath, $group_id]);
            echo json_encode(['status' => 'success', 'avatar_url' => $targetPath]);
            exit;
        }
    }
    echo json_encode(['status' => 'error']);
    exit;
}

if ($action === 'kick_member') {
    $group_id = (int)($_POST['group_id'] ?? 0);
    $target_user_id = (int)($_POST['target_user_id'] ?? 0);
    $pdo->prepare("DELETE FROM group_members WHERE group_id = ? AND user_id = ?")->execute([$group_id, $target_user_id]);
    echo json_encode(['status' => 'success']);
    exit;
}

if ($action === 'add_members') {
    $group_id = (int)($_POST['group_id'] ?? 0);
    $new_members = json_decode($_POST['members'] ?? '[]', true);
    $ins = $pdo->prepare("INSERT IGNORE INTO group_members (group_id, user_id, role) VALUES (?, ?, 'member')");
    foreach ($new_members as $m_id) { $ins->execute([$group_id, (int)$m_id]); }
    echo json_encode(['status' => 'success']);
    exit;
}
?>