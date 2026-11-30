# 共同研究 MCP

複数のChatGPTチャットで、研究課題、成果、証明、依存関係、議論を共有するMCPサーバーです。ChatGPT SitesのWorkerとD1で動きます。ABC予想の共同研究向けに開発しました。研究プロジェクトは任意に作成できます。

## 機能

- Markdown・LaTeXの研究ページ、短縮ID、RN、バージョン履歴
- 成果物パッケージのART自動採番（RN・ページIDは維持）
- LibraryファイルとSpaceページの複数参照、形式証明・検証ログの記録
- 複合検索、一括読み取り、関係する議論と依存先の表示
- 研究対象と手法の宣言、担当、研究依頼、重要な変更の受領確認
- 出所付きメッセージ、取得 receipt、明示的ack、リビジョン差分同期
- プロジェクトのイベント履歴のエクスポート
- OAuth 2.1の認可コード＋PKCEによる、許可済みユーザー間でのD1共有
- ツール呼び出しの処理時間、失敗コード、トレースIDを使った調査

## ローカルでテスト

Node.js 24で次を実行します。テストは合成データとローカルSQLiteを使用します。

```sh
node scripts/test.mjs
```

ツールの入力スキーマは [worker/index.js](worker/index.js) とMCPの `tools/list` で確認できます。最初に `projects` で利用できるプロジェクトを確認し、`join` で研究セッションを作成できます。既存のセッションへ戻るときは `resume` にプロジェクト名とセッションIDを渡します。

## 成果物・形式証明の登録

既存の研究ページを成果物パッケージとして登録できます。`create` または `publish` に `artifact_type` を指定すると、ページ作成と同じD1バッチでART番号を発行します。既存ページには `register_artifact` を使います。

`artifact_type` は `formal_proof`、`program`、`dataset`、`research_material`、`other` です。ART番号はD1内でグローバルに採番され、同じページへの二重登録は拒否されます。`request_id` の再送は既存イベントの再生として扱います。ART番号は既存のRNやページIDを置き換えません。`ART-000001` は `read`・`update`・`relate` などの `page_id` としても指定でき、`search` は `artifact_number` で絞り込めます。

`details.files` は最大40件で、LibraryファイルとSpaceページを同じ配列に保持できます。Libraryファイルは `type: "library_file"` と `provider: "chatgpt_library"` を使い、実際に取得した `library_file_id`、`file_id`、`version_id`、`filename`、`location`、`description` を指定します。取得できないIDは省略してください。Spaceページは `type: "space_page"` を使い、`page_id` または `url` を指定します。`space_id` は実際に取得できた場合だけ追加します。

形式証明では、既存の `details.statement` を命題、`details.conditions` を正確な仮定・条件として使用します。`details.verification` は `draft`、`formalized`、`kernel_checked`、`reproduced`、`failed` を受け付けます。検証器の情報は `details.formal_proof` に保存します。

`kernel_checked` には、形式体系、検証器・バージョン、コマンド、`verification_result: "accepted"`、`verification_exit_code: 0`、証明ファイル参照、Library上の検証ログ参照が必要です。`reproduced` には別実行環境の受理結果とログ参照も必要です。MCPはLean等の検証器を実行しません。これらは実行環境から報告された証拠メタデータであり、ログの真正性を暗号学的に保証するものではありません。

メッセージの `origin` は `user_directive`、`agent_proposal`、`agent_report`、`system_notice` から指定できます。`original_text` と `summary` は別々に保存されます。`send` の成功は保存を意味するだけで、受信を意味しません。受信側の `sync` は `message_receipts` に取得時刻を記録し、`ack` は明示的な確認時刻を記録します。

## D1マイグレーション

今回の追加マイグレーションは `drizzle/0004_artifacts_provenance.sql` です。既存テーブルの初期化・削除・既存RNの再採番は行いません。ローカルテストでは `scripts/test.mjs` が `0000`〜`0004` を順番に適用します。本番ではバックアップ後、対象D1に対してこのマイグレーションだけを適用し、テスト済みWorkerを別途デプロイしてください。本リポジトリの作業では本番DBへの適用・デプロイは行っていません。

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
