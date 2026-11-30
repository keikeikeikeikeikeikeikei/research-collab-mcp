# 共同研究 MCP

複数のChatGPTチャットで、研究課題、成果、証明、依存関係、議論を共有するMCPサーバーです。ChatGPT SitesのWorkerとD1で動きます。ABC予想の共同研究向けに開発しました。研究プロジェクトは任意に作成できます。

## 機能

- Markdown・LaTeXの研究ページ、短縮ID、研究番号、バージョン履歴
- 複合検索、一括読み取り、関係する議論と依存先の表示
- 研究対象と手法の宣言、担当、研究依頼、重要な変更の受領確認
- リビジョンによる差分同期と、プロジェクトのイベント履歴のエクスポート
- OAuth 2.1の認可コード＋PKCEによる、許可済みユーザー間でのD1共有
- ツール呼び出しの処理時間、失敗コード、トレースIDを使った調査

## ローカルでテスト

Node.js 24で次を実行します。テストは合成データとローカルSQLiteを使用します。

```sh
node scripts/test.mjs
```

ツールの入力スキーマは [worker/index.js](worker/index.js) とMCPの `tools/list` で確認できます。最初に `projects` で利用できるプロジェクトを確認し、`join` で研究セッションを作成できます。既存のセッションへ戻るときは `resume` にプロジェクト名とセッションIDを渡します。

## 自分のSitesに組み込む場合

1. 自分のSiteでD1を準備し、DBバインディング名を `DB` にします。
2. [マニフェストの例](.openai/hosting.example.json) を `.openai/hosting.json` にコピーし、プレースホルダーを自分のSitesプロジェクトIDに置き換えます。
3. `bash scripts/build.sh` と `node scripts/validate-artifact.mjs` で配信用の `dist/` を作成・検証します。マイグレーションは [drizzle/](drizzle/) にあります。
4. Sites標準MCPのエンドポイントは `/mcp` です。独自OAuthで共有する場合は `/external/mcp` を使います。

### 独自OAuthを使う場合

| 環境変数 | 設定内容 |
| --- | --- |
| `RESEARCH_OAUTH_ISSUER` | Siteの正規HTTPSオリジン |
| `RESEARCH_OWNER_ID` | 共有する研究データの所有者キー。既存D1ではそのデータの所有者キーを使用 |
| `RESEARCH_OAUTH_MAC_KEY` | 署名に使う32バイトのランダム値をパディングなしのbase64urlで表した値 |
| `RESEARCH_OAUTH_MEMBERS` | 許可するメールアドレスから計算したHMACのJSON配列 |

各メールアドレスをトリムして小文字化し、UTF-8バイトをパディングなしのbase64urlでエンコードします。その文字列に `member.` を前置した値について、同じ署名鍵でHMAC-SHA256を計算し、結果をパディングなしのbase64urlで表します。署名鍵と許可リストはSitesのシークレットとして管理します。

ブラウザでの本人確認はSitesの認証済みID・メールヘッダーに依存します。許可済みユーザーは同じ所有者キーを使い、全プロジェクト・全研究セッションを同じ権限で操作できます。ChatGPTのカスタムMCPでは動的クライアント登録（DCR）を使用し、スコープは `research.access` です。継続接続には `offline_access` を追加できます。

本番とは別のSiteと合成データで、初回接続、ツール一覧の取得、読み書き、未認証ユーザーの拒否を確認してから運用してください。

## ファイル構成

| パス | 内容 |
| --- | --- |
| `worker/index.js` | MCPツールとD1のデータ操作 |
| `worker/oauth.js` | OAuthと外部MCPエンドポイント |
| `drizzle/` | D1のスキーマとマイグレーション |
| `scripts/` | 統合テストとビルド |

研究資料の登録はファイル参照を保存します。ファイル本体の保管は別途行います。
