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

if ($action === 'post_story') {
    if (!isset($_FILES['story_image'])) {
        echo json_encode(['status' => 'error', 'message' => 'No image uploaded']);
        exit;
    }

    $file = $_FILES['story_image'];
    $caption = trim($_POST['caption'] ?? '');
    $ext = strtolower(pathinfo($file['name'], PATHINFO_EXTENSION));
    $allowed = ['jpg', 'jpeg', 'png', 'webp'];

    if (!in_array($ext, $allowed)) {
        echo json_encode(['status' => 'error', 'message' => 'Invalid format']);
        exit;
    }

    $uploadDir = 'uploads/stories/';
    if (!is_dir($uploadDir)) mkdir($uploadDir, 0777, true);

    $targetPath = $uploadDir . 'story_' . $user_id . '_' . time() . '.' . $ext;

    if (move_uploaded_file($file['tmp_name'], $targetPath)) {
        $stmt = $pdo->prepare("INSERT INTO user_stories (user_id, media_url, caption, expires_at) VALUES (?, ?, ?, DATE_ADD(NOW(), INTERVAL 24 HOUR))");
        $stmt->execute([$user_id, $targetPath, $caption]);
        echo json_encode(['status' => 'success']);
    } else {
        echo json_encode(['status' => 'error', 'message' => 'Upload failed']);
    }
    exit;
}

if ($action === 'get_stories') {
    $stmt = $pdo->prepare("
        SELECT s.id, s.media_url, s.caption, s.created_at, u.id as user_id, u.fullname, u.avatar 
        FROM user_stories s
        JOIN users u ON u.id = s.user_id
        WHERE s.expires_at > NOW()
        ORDER BY s.created_at DESC
    ");
    $stmt->execute();
    $rawStories = $stmt->fetchAll();

    $grouped = [];
    foreach ($rawStories as $st) {
        $uid = $st['user_id'];
        if (!isset($grouped[$uid])) {
            $grouped[$uid] = [
                'user_id' => $uid,
                'fullname' => $st['fullname'],
                'avatar' => $st['avatar'] && trim($st['avatar']) !== '' ? $st['avatar'] : null,
                'items' => []
            ];
        }
        $grouped[$uid]['items'][] = [
            'id' => $st['id'],
            'media_url' => $st['media_url'],
            'caption' => $st['caption'],
            'created_at' => $st['created_at']
        ];
    }

    echo json_encode(array_values($grouped));
    exit;
}
?>