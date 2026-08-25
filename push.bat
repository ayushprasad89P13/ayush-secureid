@echo off
git config --global user.email "ayushprasad89P13@users.noreply.github.com"
git config --global user.name "Ayush Prasad"
git add .
git commit -m "Initial production release: SecureID IAM Portal"
git branch -M main
git remote add origin https://github.com/ayushprasad89P13/ayush-secureid.git 2>nul
git push -u origin main
