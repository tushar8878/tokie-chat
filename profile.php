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

if ($action === 'get_profile') {
    $target_id = isset($_GET['user_id']) ? (int)$_GET['user_id'] : $user_id;
    $stmt = $pdo->prepare("SELECT id, fullname, username, phone_number, bio, avatar, created_at FROM users WHERE id = ?");
    $stmt->execute([$target_id]);
    $user = $stmt->fetch();

    if ($user) {
        if (empty($user['avatar']) || trim($user['avatar']) === '') {
            $user['avatar'] = null;
        }
        echo json_encode(['status' => 'success', 'data' => $user]);
    } else {
        echo json_encode(['status' => 'error', 'message' => 'User not found']);
    }
    exit;
}

if ($action === 'update_profile') {
    $csrf = $_POST['csrf_token'] ?? '';
    if (!verify_csrf($csrf)) { echo json_encode(['status' => 'error', 'message' => 'Token expired']); exit; }

    $fullname = htmlspecialchars(trim($_POST['fullname'] ?? ''), ENT_QUOTES, 'UTF-8');
    $bio = htmlspecialchars(trim($_POST['bio'] ?? ''), ENT_QUOTES, 'UTF-8');

    $pdo->prepare("UPDATE users SET fullname = ?, bio = ? WHERE id = ?")->execute([$fullname, $bio, $user_id]);
    echo json_encode(['status' => 'success']);
    exit;
}

if ($action === 'upload_dp') {
    $csrf = $_POST['csrf_token'] ?? '';
    if (!verify_csrf($csrf)) { echo json_encode(['status' => 'error', 'message' => 'Token expired']); exit; }

    if (isset($_FILES['avatar_file'])) {
        $file = $_FILES['avatar_file'];
        $ext = strtolower(pathinfo($file['name'], PATHINFO_EXTENSION));
        $allowed = ['jpg', 'jpeg', 'png', 'webp'];

        if (!in_array($ext, $allowed)) {
            echo json_encode(['status' => 'error', 'message' => 'Invalid image format']);
            exit;
        }

        $uploadDir = 'uploads/avatars/';
        if (!is_dir($uploadDir)) mkdir($uploadDir, 0777, true);

        $targetPath = $uploadDir . 'user_' . $user_id . '_' . time() . '.' . $ext;
        if (move_uploaded_file($file['tmp_name'], $targetPath)) {
            $pdo->prepare("UPDATE users SET avatar = ? WHERE id = ?")->execute([$targetPath, $user_id]);
            echo json_encode(['status' => 'success', 'avatar_url' => $targetPath]);
            exit;
        }
    }
    echo json_encode(['status' => 'error', 'message' => 'Upload failed']);
    exit;
}
?>