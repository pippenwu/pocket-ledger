# pocket-ledger

手機用的簡單記帳本（PWA）。

- 記帳：輸入金額、選分類、送出，時間自動記錄，並依時段推薦分類
- 外幣：依時區建議當地幣別，用當天匯率換成台幣存下來，原幣金額一起保留
- 月份：每個月分開看收入、支出、盈餘，點日期看當天明細，右滑修改、左滑刪除
- 統計：每個月各分類和細項的支出
- 匯出：明細 CSV 和年度總表 CSV

帳目存在使用者自己的裝置上（`localStorage`），這個儲存庫不含任何帳目。

自動備份預設關閉。開啟後，帳目會先在手機上用隨機金鑰加密（AES-GCM），再送到 `/api/backup` 存進 Vercel Blob 私人空間；伺服器拿不到金鑰，換手機時輸入金鑰就能還原。自己架設時，要在 Vercel 專案建立一個 Private 的 Blob storage。

## 開發

純 HTML、CSS、JavaScript，不需要建置，任何靜態網站空間都能放。本機預覽：

```sh
python3 -m http.server 8000
```

圖示來自 [Phosphor Icons](https://phosphoricons.com)（MIT），見 `THIRD_PARTY.md`。

改版時要把 `sw.js` 的 `CACHE` 版本號加一，手機才會換成新版。
