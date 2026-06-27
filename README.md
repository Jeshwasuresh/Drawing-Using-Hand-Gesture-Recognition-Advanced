# HandVision Pro - AI Hand Tracking

An advanced, AI-powered hand tracking and finger counting web application built using MediaPipe and Django. HandVision Pro features real-time detection, an interactive "Air Canvas" for writing and drawing with gestures, and a premium UI with real-time feedback. All processing is done locally, prioritizing your privacy.

## Features

- **Real-time Hand Tracking & Finger Counting:** Accurate and fast detection using MediaPipe.
- **Air Canvas:** Draw and interact with a digital canvas using just your index finger.
- **Advanced Gesture Controls:** Support for 15+ interactive hand signs to trigger various actions:
  - **Draw:** Index finger only
  - **Shrink/Grow Brush:** Multi-finger gestures
  - **Shape Snap:** Draw a shape and hold still for 5 seconds to snap it
  - **Change Colors & Tools:** Gestures like Pinky Promise (Pink), Rock On (Purple), L-Shape (Undo), and many more!
  - **Toggle UI:** Hide/Show interface by making a fist
- **Premium User Interface:** Modern aesthetics with dark mode, smooth animations, and Lucide icons.
- **Customizable Camera Settings:** Adjust video width and height for optimal performance directly from the sidebar.

## Technologies Used

- **Backend:** Python, Django Framework
- **Frontend:** HTML, Vanilla CSS, JavaScript
- **AI/Computer Vision:** [MediaPipe Hands API](https://developers.google.com/mediapipe/solutions/vision/hand_landmarker)
- **Icons & Typography:** Lucide Icons, Google Fonts (Outfit)

## Setup and Installation

Follow these steps to run the project locally on your machine:

1. **Clone the repository (or initialize it if you haven't):**
   ```bash
   git clone <your-repository-url>
   cd hand_gesture_project
   ```

2. **Create a virtual environment:**
   ```bash
   python -m venv .venv
   ```

3. **Activate the virtual environment:**
   - **Windows:**
     ```bash
     .venv\Scripts\activate
     ```
   - **macOS/Linux:**
     ```bash
     source .venv/bin/activate
     ```

4. **Install the dependencies:**
   ```bash
   pip install -r requirements.txt
   ```

5. **Run the Django development server:**
   ```bash
   python manage.py runserver
   ```

6. **Open the Application:**
   Navigate to `http://localhost:8000` in your web browser. Make sure to **allow camera access** when prompted to start tracking!

## Privacy First
HandVision Pro processes all camera feeds locally in your browser using the MediaPipe JavaScript API. No video data or images are sent to or stored on any external servers.

## Contributing
Feel free to fork the repository, open issues, and submit pull requests if you have any ideas to improve the gesture recognition or add new features to the Air Canvas.

## License
[MIT License

Copyright (c) 2026 Jeshwasuresh

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.](LICENSE)
