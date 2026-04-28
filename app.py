from flask import Flask, render_template, request, jsonify, Response
from scanner import PortScanner
import json

app = Flask(__name__)

@app.route('/')
def index():
    return render_template('index.html')

@app.route('/scan', methods=['POST'])
def scan():
    data = request.get_json()
    target = data.get('target', '').strip()
    start_port = int(data.get('start_port', 1))
    end_port = int(data.get('end_port', 1024))
    threads = int(data.get('threads', 100))
    timeout = float(data.get('timeout', 0.5))

    if not target:
        return jsonify({'error': 'Target IP or hostname is required'}), 400
    if start_port < 1 or end_port > 65535 or start_port > end_port:
        return jsonify({'error': 'Invalid port range (1-65535)'}), 400
    if end_port - start_port > 9999:
        return jsonify({'error': 'Port range too large. Max 10,000 ports per scan.'}), 400

    def generate():
        scanner = PortScanner(target, start_port, end_port, threads, timeout)
        for result in scanner.scan_stream():
            yield f"data: {json.dumps(result)}\n\n"

    return Response(generate(), mimetype='text/event-stream',
                    headers={'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no'})

@app.route('/resolve', methods=['POST'])
def resolve():
    data = request.get_json()
    target = data.get('target', '').strip()
    if not target:
        return jsonify({'error': 'Target required'}), 400
    import socket
    try:
        ip = socket.gethostbyname(target)
        return jsonify({'ip': ip, 'hostname': target})
    except socket.gaierror:
        return jsonify({'error': f'Cannot resolve hostname: {target}'}), 400

if __name__ == '__main__':
    app.run(debug=True, host='0.0.0.0', port=5000)