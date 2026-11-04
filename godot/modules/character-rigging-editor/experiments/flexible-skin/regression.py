"""Run unchanged legacy commands, retain their reports here, restore report files."""
import json
from pathlib import Path
import shutil
import subprocess
import sys

HERE=Path(__file__).resolve().parent
MODULE=HERE.parents[1]
REPO=HERE.parents[4]
OUT=HERE/'exports/regression'
OUT.mkdir(exist_ok=True)


def run():
    shell=shutil.which('pwsh')
    if not shell:raise RuntimeError('PowerShell 7 (pwsh) is required by the existing Start-Process runner')
    commands=[('test',MODULE/'test-validation.json'),('soma-test',MODULE/'soma/test-validation.json')]
    results=[]
    for action,report in commands:
        original=report.read_bytes() if report.exists() else None
        try:
            command=[shell,'-NoProfile','-File',str(MODULE/'run.ps1'),action]
            process=subprocess.run(command,cwd=REPO,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
            (OUT/(action+'.log')).write_bytes(process.stdout)
            if report.exists():shutil.copyfile(report,OUT/(action+'.json'))
            results.append(dict(command='run.ps1 '+action,exit_code=process.returncode,passed=process.returncode==0,log=action+'.log'))
            print({'regression':action,'exit_code':process.returncode},flush=True)
            if process.returncode:print(process.stdout.decode('utf-8',errors='replace'),flush=True)
        finally:
            # These are generated test reports only, never source poses/calibrations.
            if original is not None:report.write_bytes(original)
            elif report.exists():report.unlink()
    (OUT/'results.json').write_text(json.dumps(results,indent=2)+'\n',encoding='utf-8')
    sys.exit(0 if all(r['passed']for r in results) else 1)


if __name__=='__main__':run()
