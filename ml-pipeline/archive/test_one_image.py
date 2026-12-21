import mediapipe as mp
from mediapipe.tasks.python import vision, BaseOptions
import glob

sample = glob.glob(r"D:\MotionForge-3D\ml-pipeline\data\extracted\processed-test\squat\*\*.jpg")[0]
print("Testing on:", sample)

options = vision.PoseLandmarkerOptions(
    base_options=BaseOptions(model_asset_path=r"D:\MotionForge-3D\ml-pipeline\pose_landmarker_full.task"),
    running_mode=vision.RunningMode.IMAGE,
    num_poses=1,
    min_pose_detection_confidence=0.3,
)
landmarker = vision.PoseLandmarker.create_from_options(options)

mp_image = mp.Image.create_from_file(sample)
result = landmarker.detect(mp_image)

print("type(result):", type(result))
print("has pose_landmarks:", hasattr(result, "pose_landmarks"), len(result.pose_landmarks) if hasattr(result, "pose_landmarks") else None)
print("has pose_world_landmarks:", hasattr(result, "pose_world_landmarks"), len(result.pose_world_landmarks) if hasattr(result, "pose_world_landmarks") else None)

if result.pose_world_landmarks:
    lm = result.pose_world_landmarks[0]
    print("num landmarks:", len(lm))
    print("landmark 11 (left shoulder):", lm[11].x, lm[11].y, lm[11].z, "visibility:", lm[11].visibility)
    print("landmark 25 (left knee):", lm[25].x, lm[25].y, lm[25].z, "visibility:", lm[25].visibility)
else:
    print("NO POSE DETECTED on this sample")
