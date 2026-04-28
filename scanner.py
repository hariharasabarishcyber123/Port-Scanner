import socket
import threading
import time
from queue import Queue
from utils.service_map import SERVICE_MAP

class PortScanner:
    def __init__(self, target, start_port, end_port, max_threads=100, timeout=0.5):
        self.target = target
        self.start_port = start_port
        self.end_port = end_port
        self.max_threads = min(max_threads, 200)
        self.timeout = timeout
        self.results = []
        self.lock = threading.Lock()
        self.queue = Queue()
        self.resolved_ip = None

    def resolve_target(self):
        try:
            self.resolved_ip = socket.gethostbyname(self.target)
            return True
        except socket.gaierror:
            return False

    def check_port(self, port):
        try:
            sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
            sock.settimeout(self.timeout)
            result = sock.connect_ex((self.resolved_ip, port))
            banner = None
            if result == 0:
                try:
                    sock.send(b'HEAD / HTTP/1.0\r\n\r\n')
                    banner = sock.recv(128).decode('utf-8', errors='ignore').strip()
                    banner = banner[:80] if banner else None
                except:
                    pass
            sock.close()
            return result == 0, banner
        except socket.error:
            return False, None

    def worker(self):
        while True:
            port = self.queue.get()
            if port is None:
                break
            is_open, banner = self.check_port(port)
            with self.lock:
                self.results.append({
                    'port': port,
                    'status': 'open' if is_open else 'closed',
                    'service': SERVICE_MAP.get(port, 'unknown'),
                    'banner': banner
                })
            self.queue.task_done()

    def scan_stream(self):
        if not self.resolve_target():
            yield {
                'type': 'error',
                'message': f'Cannot resolve host: {self.target}'
            }
            return

        total_ports = self.end_port - self.start_port + 1
        yield {
            'type': 'start',
            'target': self.target,
            'ip': self.resolved_ip,
            'start_port': self.start_port,
            'end_port': self.end_port,
            'total': total_ports
        }

        # Fill queue
        for port in range(self.start_port, self.end_port + 1):
            self.queue.put(port)

        # Sentinel values
        num_threads = min(self.max_threads, total_ports)
        for _ in range(num_threads):
            self.queue.put(None)

        # Start workers
        threads = []
        for _ in range(num_threads):
            t = threading.Thread(target=self.worker)
            t.daemon = True
            t.start()
            threads.append(t)

        # Stream progress
        start_time = time.time()
        last_count = 0
        while any(t.is_alive() for t in threads):
            time.sleep(0.3)
            with self.lock:
                current = len(self.results)
            if current > last_count:
                with self.lock:
                    new_results = self.results[last_count:current]
                for r in new_results:
                    yield {
                        'type': 'result',
                        'port': r['port'],
                        'status': r['status'],
                        'service': r['service'],
                        'banner': r['banner'],
                        'scanned': current,
                        'total': total_ports,
                        'elapsed': round(time.time() - start_time, 1)
                    }
                last_count = current

        for t in threads:
            t.join()

        # Flush remaining
        with self.lock:
            remaining = self.results[last_count:]
        for r in remaining:
            yield {
                'type': 'result',
                'port': r['port'],
                'status': r['status'],
                'service': r['service'],
                'banner': r['banner'],
                'scanned': total_ports,
                'total': total_ports,
                'elapsed': round(time.time() - start_time, 1)
            }

        with self.lock:
            open_ports = [r for r in self.results if r['status'] == 'open']

        yield {
            'type': 'complete',
            'total': total_ports,
            'open_count': len(open_ports),
            'closed_count': total_ports - len(open_ports),
            'elapsed': round(time.time() - start_time, 1),
            'open_ports': sorted([r['port'] for r in open_ports])
        }
