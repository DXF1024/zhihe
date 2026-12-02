"""Offline owner recovery. Stop service, run locally with OS access; never pass passwords on CLI."""
import argparse, getpass, sqlite3, sys
from pathlib import Path
from datetime import datetime
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'server'))
import auth
parser=argparse.ArgumentParser()
parser.add_argument('--database',required=True)
parser.add_argument('--username',required=True)
args=parser.parse_args()
path=Path(args.database).resolve()
if not path.is_file():raise SystemExit('Database not found')
password=getpass.getpass('New password (hidden): ')
if password!=getpass.getpass('Confirm password (hidden): '):raise SystemExit('Passwords differ')
problem=auth.strong_password_problem(password)
if problem:raise SystemExit(problem)
with sqlite3.connect(path) as conn:
    row=conn.execute("SELECT id FROM users WHERE username=? AND role='superadmin' AND status='active'",(args.username,)).fetchone()
    if not row:raise SystemExit('Active owner not found')
    backup=path.with_name(path.name+'.before-password-recovery-'+datetime.now().strftime('%Y%m%d-%H%M%S')+'.bak')
    with sqlite3.connect(backup) as dest:conn.backup(dest)
    digest,salt=auth.hash_password(password)
    conn.execute('BEGIN IMMEDIATE')
    conn.execute('UPDATE users SET password_hash=?,salt=? WHERE id=?',(digest,salt,row[0]))
    conn.execute('DELETE FROM sessions WHERE user_id=?',(row[0],))
    conn.execute('DELETE FROM password_resets WHERE user_id=?',(row[0],))
    conn.commit()
print('Password recovered; previous sessions and reset tokens revoked.')
