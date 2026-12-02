"""Serialize local application writes across threads/processes, including version checks."""
import os
import hashlib
import tempfile
from pathlib import Path
import threading
from functools import wraps
from contextlib import contextmanager
import config

_lock=threading.RLock()
_local=threading.local()

@contextmanager
def writing():
    with _lock:
        if getattr(_local,'depth',0):
            _local.depth+=1
            try: yield
            finally: _local.depth-=1
            return
        key=hashlib.sha256(str(config.VAULT.resolve()).encode()).hexdigest()
        with (Path(tempfile.gettempdir())/('zhihe-write-'+key+'.lock')).open('a+b') as handle:
            handle.seek(0,2)
            if not handle.tell(): handle.write(b'0');handle.flush()
            handle.seek(0)
            if os.name=='nt':
                import msvcrt
                msvcrt.locking(handle.fileno(),msvcrt.LK_LOCK,1)
            else:
                import fcntl
                fcntl.flock(handle.fileno(),fcntl.LOCK_EX)
            _local.depth=1
            try: yield
            finally:
                _local.depth=0
                handle.seek(0)
                if os.name=='nt': msvcrt.locking(handle.fileno(),msvcrt.LK_UNLCK,1)
                else: fcntl.flock(handle.fileno(),fcntl.LOCK_UN)

def coordinated(fn):
    @wraps(fn)
    def wrapped(*args,**kwargs):
        with writing(): return fn(*args,**kwargs)
    return wrapped
