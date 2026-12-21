@echo off
chcp 65001 >nul
cd /d "D:\网站bambooflooringchina"
echo [%date% %time%] 启动自动补标题任务...
node scripts\auto-titles.mjs
echo [%date% %time%] 任务结束，退出码: %errorlevel%
