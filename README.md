# 2026 九合一選舉・多新聞台即時開票整合系統

整合全台 **22 縣市長** 與 **221 議員選區** 的多新聞台即時開票戰情室，支援 **本地 Node SSE 模式** 與 **GitHub Pages 直連即時模式**。

## 資料來源與欄位

- **縣市長（22 縣市）**：中選會、TVBS、三立、東森、華視、ETtoday、Yahoo奇摩、壹電視（動態）
- **縣市議員（221 選區）**：中選會／聯合報、TVBS、三立新聞網（含應選席次安全門檻線、婦女保障名額標記、政黨席次推估）

## 雙模式運作架構

1. **本地 Node.js SSE 模式**：執行 `npm start`（預設 `http://localhost:3888`），由後端伺服器彙整全 8 台資料並透過 `/api/stream` SSE 秒級推播。
2. **GitHub Pages 直連即時模式**：靜態部署 `docs/` 後，前端會先載入 `docs/data/snapshot.json` 與 `docs/data/councilors.json` 作為基準，並每 10 秒直接從瀏覽器輪詢支援 CORS (`Access-Control-Allow-Origin: *`) 的即時端點（TVBS、自由時報／三立／中選會、Yahoo Datawrapper、TVBS 議員）；GitHub Actions 另每 5 分鐘定期更新靜態基準快照。

## 本地執行

```bash
npm start
# 產出最新靜態快照至 docs/data/
npm run build:data
```
