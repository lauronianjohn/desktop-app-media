@echo off
echo ========================================
echo  Building scene_detect.exe with PyInstaller
echo ========================================

:: Check Python
python --version >nul 2>&1
if errorlevel 1 (
  echo ERROR: Python is not installed or not in PATH.
  echo Download from https://python.org
  pause
  exit /b 1
)

:: Install dependencies
echo Installing PySceneDetect and PyInstaller...
pip install scenedetect[opencv] pyinstaller

:: Build the exe (--onefile = single exe, no folder)
echo Building exe...
python -m PyInstaller --onefile --name scene_detect --distpath resources resources\scene_detect.py

:: Cleanup PyInstaller temp files
rmdir /s /q build 2>nul
del scene_detect.spec 2>nul

echo.
echo ========================================
echo  Done! scene_detect.exe is in resources\
echo ========================================
pause
