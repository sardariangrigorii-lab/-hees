@echo off
chcp 65001 >nul
cd /d "%~dp0"
where py >nul 2>nul && (py -3 server.py & goto :eof)
where python >nul 2>nul && (python server.py & goto :eof)
echo Не найден Python 3. Установите его с https://www.python.org/downloads/ (отметьте "Add to PATH") и запустите этот файл снова.
pause
