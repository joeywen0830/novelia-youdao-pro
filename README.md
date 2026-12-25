# Novelia 有道智慧翻譯助手 · GitHub Pages

## 首次部署
1. 登入 GitHub，建立新的 public repository，建議名稱 `novelia-youdao-pro`。
2. 將本資料夾內的全部檔案及 `releases` 資料夾上傳到 main 分支。保留目錄結構。
3. Settings → Pages → Build and deployment → Deploy from a branch → main → /(root) → Save。
4. 等候 Pages 部署完成，開啟 Pages 設定顯示的實際網站 URL。
5. 按安裝頁的「下載匯入檔」，在 Chrome 書籤管理員匯入，再將書籤放在 Google 帳戶的書籤列。
6. 開啟 Novelia 收藏頁並點擊書籤。其他 Chrome 桌面裝置同步同一書籤後，無須選檔。

## 更新原則
- `bootstrap-v1.js` 是固定啟動器；請勿直接覆寫。安裝頁與書籤含該檔的 SRI 雜湊。
- 將新版程式放在 releases/runtime-X.Y.Z.js，再更新 manifest.json 的版本、相對路徑、SHA-256 SRI。不要重命名或刪除舊版檔案。
- 更新 manifest 後，舊書籤下次執行會載入新版；原頁的舊工具應先關閉並重新整理。
- 若需修正 bootstrap，另建新版本並重新產生書籤。
- 初始版本：1.1.3，含 Rlog／Key 錯誤暫停、佇列及個人配色。

## 注意
公開 Pages 只發布程式，不含小說、登入憑證、帳戶資料或本機執行紀錄。外部站點需允許腳本與 JSON 跨站存取（CORS），原站 CSP 亦需允許載入。不要關閉網站安全政策。SRI 驗證啟動器與版本檔符合各自的雜湊；版本清單由你掌控的同一 GitHub Pages 儲存庫發布，因此仍需信任該儲存庫。HTTPS 下載會向 GitHub 傳送一般 HTTP 請求，程式不向 GitHub 傳送小說內容。原站設定仍儲存在本機。
