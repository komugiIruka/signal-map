# signal-map（信号機マップ）

地図上に信号機を置いて、赤/青の秒数を決めるとそのタイミングでずっと色が表示されるWebアプリ。

- 現在地を取得して地図を表示
- 地図の好きな場所に信号機を設置
- 秒数は数値入力、または本物の信号を見ながらボタンで実測
- データは各自のブラウザ（localStorage）に保存。ログイン・データベース不要
- 静的サイト（`index.html` 1ファイル）なので Cloudflare Pages / Workers にそのまま置ける

## デプロイ

Cloudflare Workers Builds と Git 連携済み。`main` ブランチに push すると自動でデプロイされます。
公開URL: https://signal-map.mario-yuto-2005.workers.dev
