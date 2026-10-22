import concurrent.futures
import fcntl
import json
import os
import pty
import re
import select
import struct
import subprocess
import termios
import time
from pathlib import Path

project = str(Path(__file__).resolve().parent.parent)

def check(size):
    columns, rows = size
    master, slave = pty.openpty()
    fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack('HHHH', rows, columns, 0, 0))
    environment = dict(os.environ, TERM='xterm-256color', CI='false', HUB_BASE_URL='', GODPHERHACK_REDUCED_MOTION='1')
    process = subprocess.Popen(['node', '--import', 'tsx', 'test/fixtures/terminal.tsx'], cwd=project, env=environment, stdin=slave, stdout=slave, stderr=slave, start_new_session=True)
    os.close(slave)
    output = bytearray()
    def receive(pattern, timeout=120):
        begin = len(output)
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            if select.select([master], [], [], 0.1)[0]:
                try:
                    chunk = os.read(master, 65536)
                except OSError:
                    chunk = b''
                if not chunk:
                    break
                output.extend(chunk)
                if pattern in output[begin:]:
                    return
            if process.poll() is not None:
                break
        raise RuntimeError(f'{columns}x{rows}: missing {pattern!r}; output tail: {bytes(output[-2500:])!r}')
    def prompt(text, result):
        os.write(master, text.encode())
        time.sleep(0.2)
        os.write(master, b'\r')
        receive(result)
        time.sleep(0.2)
    try:
        receive(b'local-ui-fixture')
        prompt('long', b'Observation 80')
        prompt('inspect', b'The investigation completed')
        os.write(master, b'\x0f')
        receive(b'Tool output')
        os.write(master, b'\x1b[6~')
        time.sleep(0.2)
        os.write(master, b'\x1b')
        time.sleep(0.4)
        prompt('wait', b'Thinking')
        os.write(master, b'\x1b')
        receive(b'Stopped.')
        prompt('/help', b'Show commands')
        os.write(master, b'x' * 3000)
        time.sleep(0.3)
        os.write(master, b'\x15')
        time.sleep(0.2)
        os.write(master, b'/exit')
        time.sleep(0.2)
        os.write(master, b'\r')
        process.wait(timeout=10)
        while select.select([master], [], [], 0.1)[0]:
            try:
                output.extend(os.read(master, 65536))
            except OSError:
                break
        path = Path(f'/tmp/godpherhack-terminal-{columns}x{rows}.ansi')
        path.write_bytes(output)
        clears = len(re.findall(rb'\x1b\[(?:2|3)J', output))
        assert clears == 0, f'{clears} full-screen clears at {size}'
        assert output.count(b'Observation 1:') == 1, 'Completed transcript was redrawn'
        assert process.returncode == 0, process.returncode
        return {'viewport': f'{columns}x{rows}', 'full_screen_clears': clears, 'captured_bytes': len(output), 'exit_code': process.returncode, 'capture': str(path)}
    finally:
        if process.poll() is None:
            process.kill()
            process.wait()
        os.close(master)

with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
    for result in pool.map(check, [(80, 24), (40, 12)]):
        print(json.dumps(result), flush=True)
