"""
Scene detector using PySceneDetect (ContentDetector).
Called by Electron main process via spawn().

Usage:
  scene_detect.exe <video_path> <threshold> <min_seconds>

  threshold   : float, 0.0–1.0 (mapped from UI slider).
                Internally scaled to PySceneDetect range (15–55).
                Lower = more sensitive = more scenes.
  min_seconds : float, minimum scene duration in seconds (0 = no minimum)

Output: JSON to stdout
  { "success": true, "scenes": [ { id, title, startSeconds, endSeconds, startTime, endTime } ] }
  { "success": false, "error": "..." }
"""

import sys
import json


def seconds_to_timecode(s):
    h = int(s // 3600)
    m = int((s % 3600) // 60)
    sec = s % 60
    return f"{h:02d}:{m:02d}:{sec:06.3f}"


def main():
    if len(sys.argv) < 2:
        print(json.dumps({"success": False, "error": "No video path provided"}))
        sys.exit(1)

    video_path = sys.argv[1]
    # UI slider is 0.0–1.0. Map to PySceneDetect threshold 15–55.
    # Lower UI value = more sensitive = lower threshold.
    ui_sensitivity = float(sys.argv[2]) if len(sys.argv) > 2 else 0.6
    threshold = 15 + ui_sensitivity * 40  # 0.0 → 15, 1.0 → 55

    min_seconds = float(sys.argv[3]) if len(sys.argv) > 3 else 0.0

    try:
        from scenedetect import open_video, SceneManager
        from scenedetect.detectors import ContentDetector

        video = open_video(video_path)
        fps = video.frame_rate if hasattr(video, "frame_rate") else 24.0
        min_frames = max(1, int(min_seconds * fps)) if min_seconds > 0 else 1

        scene_manager = SceneManager()
        scene_manager.add_detector(
            ContentDetector(threshold=threshold, min_scene_len=min_frames)
        )
        scene_manager.detect_scenes(video)
        scene_list = scene_manager.get_scene_list()

        scenes = []
        for i, (start, end) in enumerate(scene_list):
            scenes.append({
                "id": i + 1,
                "title": f"Scene {i + 1}",
                "startSeconds": round(start.get_seconds(), 3),
                "endSeconds": round(end.get_seconds(), 3),
                "startTime": seconds_to_timecode(start.get_seconds()),
                "endTime": seconds_to_timecode(end.get_seconds()),
            })

        print(json.dumps({"success": True, "scenes": scenes}))

    except ImportError as e:
        print(json.dumps({"success": False, "error": f"PySceneDetect not available: {e}"}))
        sys.exit(1)
    except Exception as e:
        print(json.dumps({"success": False, "error": str(e)}))
        sys.exit(1)


if __name__ == "__main__":
    main()
