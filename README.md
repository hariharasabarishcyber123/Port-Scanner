# PortScan — Python Port Scanner Web App

A professional, real-time port scanner web application built with Python (Flask) and vanilla JavaScript.

## Project Structure

```
port_scanner/
├── app.py                  # Flask application & routes
├── scanner.py              # Core scanning engine (multi-threaded)
├── requirements.txt        # Python dependencies
├── utils/
│   ├── __init__.py
│   └── service_map.py      # Port → Service name mapping
├── templates/
│   └── index.html          # Main HTML template
└── static/
    ├── css/
    │   └── style.css       # Dark cybersecurity theme
    └── js/
        └── app.js          # Frontend logic (SSE streaming)
```

## Features

- Real-time streaming results via Server-Sent Events (SSE)
- Multi-threaded scanning (up to 200 threads)
- Service name detection for 60+ known ports
- Banner grabbing for HTTP services
- Hostname resolution
- Filter results: All / Open / Closed
- Search/filter ports and services
- Export results to CSV
- Quick presets (Top 100, Common, Web, Dev)
- Abort scan at any time

## Setup & Run

### 1. Install dependencies

```bash
pip install -r requirements.txt
```

### 2. Run the app

```bash
python app.py
```

### 3. Open in browser

```
http://localhost:5000
```

## Usage

1. Enter a target IP address (e.g., `127.0.0.1`) or hostname
2. Set port range (default: 1–1024)
3. Adjust threads and timeout if needed
4. Click **INITIATE SCAN**
5. Watch results stream in real-time
6. Export results to CSV when done

## ⚠️ Legal Warning

Only scan systems you own or have **explicit written permission** to scan.
Unauthorized port scanning may be illegal in your jurisdiction.
This tool is for **educational purposes only**.

## Technologies

- **Backend**: Python 3, Flask, socket, threading
- **Frontend**: HTML5, CSS3, Vanilla JavaScript
- **Streaming**: Server-Sent Events (SSE)
- **Fonts**: JetBrains Mono, Rajdhani (Google Fonts)