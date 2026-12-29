export const languages = { en: 'English', zh: '简体中文', ja: '日本語', es: 'Español' };
export function detect(locale) {
  const code = locale.toLowerCase().split('-')[0];
  return Object.hasOwn(languages, code) ? code : 'en';
}
export function translate(lang, key) {
  return messages[key]?.[lang] ?? key;
}
export const messages = {
  'Session history': { zh: '会话记录', ja: 'セッション履歴', es: 'Historial de sesión' },
  Overview: { zh: '概览', ja: '概要', es: 'Resumen' },
  Changes: { zh: '变更', ja: '変更', es: 'Cambios' },
  Process: { zh: '过程', ja: 'プロセス', es: 'Proceso' },
  'Task completed': { zh: '任务已完成', ja: 'タスク完了', es: 'Tarea completada' },
  'Task interrupted': { zh: '任务已中断', ja: 'タスク中断', es: 'Tarea interrumpida' },
  'Task failed': { zh: '任务失败', ja: 'タスク失敗', es: 'Tarea fallida' },
  'Task in progress': { zh: '任务进行中', ja: 'タスク実行中', es: 'Tarea en curso' },
  'Task status unavailable': { zh: '任务状态未知', ja: 'タスクの状態は不明', es: 'Estado de tarea desconocido' },
  'No test recorded': { zh: '测试未记录', ja: 'テスト記録なし', es: 'Sin pruebas registradas' },
  'Test outcome unavailable': { zh: '测试结果未知', ja: 'テスト結果は不明', es: 'Resultado de prueba desconocido' },
  'Unknown exit status': { zh: '退出状态未知', ja: '終了ステータスは不明', es: 'Estado de salida desconocido' },
  'Command succeeded': { zh: '命令成功', ja: 'コマンド成功', es: 'Comando exitoso' },
  'No output was saved': { zh: '没有保存命令输出', ja: '出力は保存されていません', es: 'No se guardó la salida' },
  'Test failed, then passed': { zh: '测试从失败到通过', ja: 'テストが再実行で成功', es: 'La prueba pasó al repetirse' },
  'Failed test has no successful rerun on record': { zh: '未记录同一测试再次通过', ja: '再実行の成功記録なし', es: 'Sin una ejecución posterior exitosa' },
  'Previous successful run': { zh: '上一次通过', ja: '前回成功した実行', es: 'Ejecución exitosa anterior' },
  'Compare the edits': { zh: '对比这段改动', ja: 'この変更を比較', es: 'Comparar estos cambios' },
  'Between failure and pass': { zh: '失败到通过之间', ja: '失敗から成功まで', es: 'Entre el fallo y el éxito' },
  'Changes between the two runs': { zh: '两次测试之间的改动', ja: '2 回の実行間の変更', es: 'Cambios entre las dos ejecuciones' },
  'Playback follows steps. Times show turn starts.': { zh: '按步骤回放，列表时间为每轮开始时间', ja: 'ステップ順に再生。時刻は各ターンの開始時刻です。', es: 'Reproducción por pasos. Las horas indican el inicio de cada turno.' },
  'Changes after failure': { zh: '失败后的改动', ja: '失敗後の変更', es: 'Cambios tras el fallo' },
  'This review link expired. Ask Codex to review the task again for a new link.': {
    zh: '复盘链接已过期。请回到 Codex 原对话，发送「重新复盘这次任务，生成新链接」。',
    ja: 'リンクの有効期限が切れました。元の Codex チャットでタスクの再確認とリンクの再発行を依頼してください。',
    es: 'Este enlace ha caducado. Pide a Codex que revise de nuevo la tarea para obtener otro enlace.',
  },
  'View failed test': { zh: '查看失败输出', ja: '失敗したテストを見る', es: 'Ver prueba fallida' },
  'View output': { zh: '查看原始输出', ja: '出力を見る', es: 'Ver salida' },
  'View code changes': { zh: '查看代码变更', ja: 'コードの変更を見る', es: 'Ver cambios de código' },
  'View process': { zh: '查看过程', ja: 'プロセスを見る', es: 'Ver proceso' },
  'Saved Codex records · no source snapshot': { zh: '仅有 Codex 会话记录 · 无源码快照', ja: 'Codex の履歴 · ソースのスナップショットなし', es: 'Historial de Codex · sin copia del código' },
  'Showing recent turns only': { zh: '仅显示最近轮次', ja: '最近のターンのみ表示', es: 'Solo se muestran los turnos recientes' },
  'Open current file in VS Code': { zh: '在 VS Code 打开当前文件', ja: 'VS Code で現在のファイルを開く', es: 'Abrir archivo actual en VS Code' },
  'Saved Codex patch': { zh: 'Codex 保存的补丁', ja: 'Codex が保存したパッチ', es: 'Parche guardado por Codex' },
  'No patch was saved': { zh: '没有保存补丁', ja: 'パッチは保存されていません', es: 'No se guardó un parche' },
  'No file changes were saved': { zh: '没有保存文件变更', ja: 'ファイル変更の記録なし', es: 'No se guardaron cambios de archivos' },
  'Unconfirmed file change': { zh: '未确认的文件变更', ja: '未確認のファイル変更', es: 'Cambio de archivo sin confirmar' },
  'User message': { zh: '用户消息', ja: 'ユーザーメッセージ', es: 'Mensaje del usuario' },
  Turn: { zh: '轮次', ja: 'ターン', es: 'Turno' },
  'Show all events': { zh: '显示全部事件', ja: 'すべてのイベントを表示', es: 'Mostrar todos los eventos' },
  'File edits': {
    zh: '文件修改',
    ja: 'ファイル編集',
    es: 'Cambios',
  },
  Commands: {
    zh: '执行命令',
    ja: 'コマンド',
    es: 'Comandos',
  },
  Tests: {
    zh: '测试',
    ja: 'テスト',
    es: 'Pruebas',
  },
  Errors: {
    zh: '错误',
    ja: 'エラー',
    es: 'Errores',
  },
  Messages: {
    zh: '消息',
    ja: 'メッセージ',
    es: 'Mensajes',
  },
  Tokens: {
    zh: '用量',
    ja: 'トークン',
    es: 'Tokens',
  },
  'Could not complete action': {
    zh: '操作失败',
    ja: '操作を完了できませんでした',
    es: 'No se pudo completar la acción',
  },
  Close: {
    zh: '关闭',
    ja: '閉じる',
    es: 'Cerrar',
  },
  Language: {
    zh: '语言',
    ja: '言語',
    es: 'Idioma',
  },
  'Light mode': {
    zh: '浅色模式',
    ja: 'ライトモード',
    es: 'Modo claro',
  },
  'Dark mode': {
    zh: '深色模式',
    ja: 'ダークモード',
    es: 'Modo oscuro',
  },
  'Copy link': {
    zh: '复制链接',
    ja: 'リンクをコピー',
    es: 'Copiar enlace',
  },
  'Link copied': {
    zh: '链接已复制',
    ja: 'リンクをコピーしました',
    es: 'Enlace copiado',
  },
  'Local link copied. It opens on this machine only.': {
    zh: '已复制本机链接，仅在本机可用。',
    ja: 'この端末でのみ開けるリンクをコピーしました',
    es: 'Enlace copiado. Solo funciona en este equipo.',
  },
  'Keyboard shortcuts': {
    zh: '快捷键',
    ja: 'キーボードショートカット',
    es: 'Atajos de teclado',
  },
  'Play or pause': {
    zh: '播放或暂停',
    ja: '再生・一時停止',
    es: 'Reproducir o pausar',
  },
  'Previous / next event': {
    zh: '上一条 / 下一条',
    ja: '前・次のイベント',
    es: 'Evento anterior o siguiente',
  },
  'Search events': {
    zh: '搜索事件',
    ja: 'イベントを検索',
    es: 'Buscar eventos',
  },
  'Close dialog or full view': {
    zh: '退出弹窗或全屏',
    ja: 'ダイアログを閉じる・全画面を終了',
    es: 'Cerrar diálogo o vista ampliada',
  },
  Highlights: {
    zh: '关键步骤',
    ja: 'ハイライト',
    es: 'Destacados',
  },
  Sessions: {
    zh: '录制记录',
    ja: 'セッション',
    es: 'Sesiones',
  },
  Demo: {
    zh: '示例',
    ja: 'デモ',
    es: 'Demo',
  },
  'Try locally': {
    zh: '本机体验',
    ja: 'ローカルで試す',
    es: 'Probar en local',
  },
  'New recording': {
    zh: '新建录制',
    ja: '新規記録',
    es: 'Nueva grabación',
  },
  'This demo only contains sample data. Install Node.js 22+ and Git, then run the following command.': {
    zh: '在线演示只有示例数据。安装 Node.js 22+ 和 Git 后，运行下面的命令。',
    ja: 'このデモはサンプルデータのみを使用します。Node.js 22 以上と Git をインストールしてから次のコマンドを実行してください。',
    es: 'Esta demo solo contiene datos de ejemplo. Instala Node.js 22 o superior y Git. Luego ejecuta este comando.',
  },
  'Copy command': {
    zh: '复制命令',
    ja: 'コマンドをコピー',
    es: 'Copiar comando',
  },
  'Record a project': {
    zh: '录制项目',
    ja: 'プロジェクトを記録',
    es: 'Grabar un proyecto',
  },
  'Open the local viewer at 127.0.0.1:4317 and select New recording.': {
    zh: '打开本机 127.0.0.1:4317，选择新建录制。',
    ja: '127.0.0.1:4317 を開き、「新規記録」を選択します。',
    es: 'Abre el visor local en 127.0.0.1:4317 y selecciona Nueva grabación.',
  },
  'Run one of these commands in your Git project on this machine. Replace the example task with your own.':
    {
      zh: '在本机 Git 项目中运行以下任意命令。请将示例任务换成实际需求。',
      ja: 'タスクを置き換えてから、この端末の Git プロジェクトでいずれかのコマンドを実行してください。',
      es: 'Ejecuta uno de estos comandos en tu proyecto Git local. Sustituye la tarea de ejemplo por la tuya.',
    },
  'When it finishes': {
    zh: '录制结束后',
    ja: '記録が終わったら',
    es: 'Al terminar',
  },
  'Open Sessions to load the recording. Source files and command output are stored locally. Review sensitive data before sharing.':
    {
      zh: '打开录制记录即可回放。源码与命令输出保存在本机，分享前请检查敏感信息。',
      ja: 'セッションから記録を開けます。ソースコードと出力は端末に保存されます。共有前に機密情報を確認してください。',
      es: 'Abre Sesiones para ver la grabación. Los archivos y las salidas se guardan en tu equipo. Revisa los datos sensibles antes de compartir.',
    },
  'Previous event': {
    zh: '上一步',
    ja: '前のイベント',
    es: 'Evento anterior',
  },
  'Next event': {
    zh: '下一步',
    ja: '次のイベント',
    es: 'Evento siguiente',
  },
  'Search files, commands, output…': {
    zh: '搜索文件、命令、输出…',
    ja: 'ファイル・コマンド・出力を検索…',
    es: 'Buscar archivos, comandos y salidas…',
  },
  'Filter events': {
    zh: '筛选事件',
    ja: 'イベントを絞り込む',
    es: 'Filtrar eventos',
  },
  'All events': {
    zh: '全部事件',
    ja: 'すべてのイベント',
    es: 'Todos los eventos',
  },
  'Playback speed': {
    zh: '播放速度',
    ja: '再生速度',
    es: 'Velocidad',
  },
  'Session timeline': {
    zh: '录制时间轴',
    ja: 'タイムライン',
    es: 'Cronología',
  },
  'Fix checkout rounding errors': {
    zh: '修复结算金额的舍入错误',
    ja: '決済金額の丸め誤差を修正',
    es: 'Corregir el redondeo del pago',
  },
  Recording: {
    zh: '录制中',
    ja: '記録中',
    es: 'Grabando',
  },
  'files changed': {
    zh: '个文件',
    ja: 'ファイル変更',
    es: 'archivos',
  },
  commands: {
    zh: '条命令',
    ja: 'コマンド',
    es: 'comandos',
  },
  errors: {
    zh: '个错误',
    ja: 'エラー',
    es: 'errores',
  },
  'test runs': {
    zh: '次测试',
    ja: '回のテスト',
    es: 'ejecuciones',
  },
  'tests passed': {
    zh: '项测试通过',
    ja: '件のテスト成功',
    es: 'pruebas correctas',
  },
  repeats: {
    zh: '次重复',
    ja: '回の繰り返し',
    es: 'repeticiones',
  },
  'Deleted file': {
    zh: '删除文件',
    ja: 'ファイル削除',
    es: 'Archivo eliminado',
  },
  'Created file': {
    zh: '新建文件',
    ja: 'ファイル作成',
    es: 'Archivo creado',
  },
  'Edited file': {
    zh: '修改文件',
    ja: 'ファイル編集',
    es: 'Archivo editado',
  },
  'Tests failed': {
    zh: '测试失败',
    ja: 'テスト失敗',
    es: 'Pruebas fallidas',
  },
  'Tests passed': {
    zh: '测试通过',
    ja: 'テスト成功',
    es: 'Pruebas correctas',
  },
  'Command failed': {
    zh: '命令失败',
    ja: 'コマンド失敗',
    es: 'Comando fallido',
  },
  'Ran command': {
    zh: '执行命令',
    ja: 'コマンド実行',
    es: 'Comando ejecutado',
  },
  'Session started': {
    zh: '开始录制',
    ja: 'セッション開始',
    es: 'Inicio de sesión',
  },
  'Agent message': {
    zh: '助手消息',
    ja: 'エージェントのメッセージ',
    es: 'Mensaje del agente',
  },
  'Token usage': {
    zh: 'Token 用量',
    ja: 'トークン使用量',
    es: 'Consumo de tokens',
  },
  'Agent error': {
    zh: '助手错误',
    ja: 'エージェントエラー',
    es: 'Error del agente',
  },
  'Recording started': {
    zh: '录制已开始',
    ja: '記録を開始しました',
    es: 'Grabación iniciada',
  },
  'No matching events': {
    zh: '无匹配事件',
    ja: '一致するイベントはありません',
    es: 'Sin resultados',
  },
  Events: {
    zh: '事件',
    ja: 'イベント',
    es: 'Eventos',
  },
  Play: {
    zh: '播放',
    ja: '再生',
    es: 'Reproducir',
  },
  Pause: {
    zh: '暂停',
    ja: '一時停止',
    es: 'Pausar',
  },
  'Next successful run': {
    zh: '下次成功运行',
    ja: '次に成功した実行',
    es: 'Siguiente ejecución correcta',
  },
  'Possible causes': {
    zh: '可能相关的修改',
    ja: '原因の候補',
    es: 'Posibles causas',
  },
  'Edits since this command last succeeded or recording began. Paths in the output are clues, not proof.':
    {
      zh: '列出同一命令上次成功后或录制开始后的改动。输出中出现的路径仅作为线索，不能证明因果。',
      ja: '前回成功した時点または記録開始からの変更です。出力に含まれるパスは手がかりであり、原因を確定するものではありません。',
      es: 'Cambios desde el último éxito del comando o desde el inicio de la grabación. Las rutas en la salida son pistas, no pruebas.',
    },
  '· Path in output': {
    zh: '· 输出中出现此路径',
    ja: '· 出力にパスあり',
    es: '· Ruta en la salida',
  },
  'No earlier edits found in this interval.': {
    zh: '此区间没有更早的修改。',
    ja: 'この期間に先行する編集はありません。',
    es: 'No hubo cambios previos en este intervalo.',
  },
  Diff: {
    zh: '差异',
    ja: '差分',
    es: 'Diff',
  },
  Code: {
    zh: '源码',
    ja: 'コード',
    es: 'Código',
  },
  'Exit full view': {
    zh: '退出全屏',
    ja: '全画面を終了',
    es: 'Reducir',
  },
  Expand: {
    zh: '展开',
    ja: '拡大',
    es: 'Ampliar',
  },
  'Deleted · previous contents': {
    zh: '已删除 · 删除前内容',
    ja: '削除前の内容',
    es: 'Eliminado · contenido anterior',
  },
  Exit: {
    zh: '退出码',
    ja: '終了コード',
    es: 'Salida',
  },
  ' passed · ': {
    zh: ' 通过 · ',
    ja: ' 件成功 · ',
    es: ' correctas · ',
  },
  ' failed': {
    zh: ' 失败',
    ja: ' 件失敗',
    es: ' fallidas',
  },
  'No output': {
    zh: '无输出',
    ja: '出力なし',
    es: 'Sin salida',
  },
  'Cumulative usage reported by the agent': {
    zh: '助手已报告的累计用量',
    ja: 'エージェントが報告した累積使用量',
    es: 'Consumo acumulado informado por el agente',
  },
  Input: {
    zh: '输入',
    ja: '入力',
    es: 'Entrada',
  },
  Output: {
    zh: '输出',
    ja: '出力',
    es: 'Salida',
  },
  Total: {
    zh: '合计',
    ja: '合計',
    es: 'Total',
  },
  'This command did not report token usage.': {
    zh: '此命令没有报告 Token 用量。',
    ja: 'このコマンドのトークン使用量は報告されていません。',
    es: 'Este comando no informó del consumo de tokens.',
  },
  'Files changed': {
    zh: '文件修改',
    ja: '変更ファイル',
    es: 'Archivos modificados',
  },
  'Test runs': {
    zh: '测试记录',
    ja: 'テスト実行',
    es: 'Ejecuciones de pruebas',
  },
  'Repeated commands': {
    zh: '重复命令',
    ja: '繰り返されたコマンド',
    es: 'Comandos repetidos',
  },
  'Across all recorded edits': {
    zh: '累计修改行数',
    ja: '全編集の合計',
    es: 'Todos los cambios registrados',
  },
  'Exact command repeats after the first run. Some may be necessary checks.': {
    zh: '同一命令首次执行后的重复运行，可能包含必要验证。',
    ja: '初回以降の同一コマンドです。必要な再確認も含まれます。',
    es: 'Repeticiones exactas tras la primera ejecución. Algunas pueden ser necesarias.',
  },
  'The timeline summary uses the latest run. Counts come from test runner output.': {
    zh: '时间轴汇总使用最近一次测试的结果，计数来自测试输出。',
    ja: '概要には直近の実行結果を表示します。件数はテスト出力から取得します。',
    es: 'El resumen muestra la última ejecución. Las cifras provienen de la salida de las pruebas.',
  },
  ' · No intervening edits': {
    zh: ' · 期间没有代码改动',
    ja: ' · 変更なし',
    es: ' · Sin cambios entre ejecuciones',
  },
  ' passed': {
    zh: ' 通过',
    ja: ' 件成功',
    es: ' correctas',
  },
  'No events': {
    zh: '没有记录',
    ja: 'イベントなし',
    es: 'Sin eventos',
  },
  Insights: {
    zh: '分析',
    ja: '分析',
    es: 'Análisis',
  },
  'Session insights': {
    zh: '录制分析',
    ja: 'セッション分析',
    es: 'Análisis de sesión',
  },
  'repeated runs': {
    zh: '次重复运行',
    ja: '回の再実行',
    es: 'repeticiones',
  },
  's measured': {
    zh: ' 秒已计时',
    ja: ' 秒（計測分）',
    es: ' s medidos',
  },
  ' repeats had no intervening file edits.': {
    zh: ' 次重复执行期间没有文件改动。',
    ja: ' 回は間にファイル変更がありません。',
    es: ' repeticiones sin cambios en los archivos.',
  },
  'Review repeats': {
    zh: '查看重复运行',
    ja: '再実行を確認',
    es: 'Ver repeticiones',
  },
  'Most recent failure': {
    zh: '最近一次失败',
    ja: '直近の失敗',
    es: 'Último fallo',
  },
  'No failures recorded.': {
    zh: '没有失败记录。',
    ja: '失敗は記録されていません。',
    es: 'No se registraron fallos.',
  },
  'Download snapshot': {
    zh: '下载快照',
    ja: 'スナップショットを保存',
    es: 'Descargar copia',
  },
  'Restore snapshot': {
    zh: '恢复快照',
    ja: 'スナップショットを復元',
    es: 'Restaurar copia',
  },
  Step: {
    zh: '步骤',
    ja: 'ステップ',
    es: 'Paso',
  },
  'Download demo files (.zip)': {
    zh: '下载示例文件 (.zip)',
    ja: 'デモファイルをダウンロード (.zip)',
    es: 'Descargar archivos de ejemplo (.zip)',
  },
  'Excluded paths (peak)': {
    zh: '排除路径（峰值）',
    ja: '除外パス数の最大値',
    es: 'Máximo de rutas excluidas',
  },
  'files in a new directory': {
    zh: '个文件将写入新目录',
    ja: 'ファイルを新規ディレクトリに復元',
    es: 'archivos en un directorio nuevo',
  },
  'Your working tree stays unchanged. Ignored untracked files, excluded paths, symlinks and files over 2 MiB are omitted.':
    {
      zh: '当前工作区保持不变。快照不包含被忽略的未跟踪文件、排除的路径、符号链接和超过 2 MiB 的文件。',
      ja: '作業ツリーは変更しません。無視された未追跡ファイル、除外対象、シンボリックリンク、2 MiB 超のファイルは含まれません。',
      es: 'Se conserva tu directorio de trabajo. Se omiten los archivos ignorados sin seguimiento, las rutas excluidas, los enlaces simbólicos y los archivos de más de 2 MiB.',
    },
  'Restore to new directory': {
    zh: '恢复到新目录',
    ja: '新規ディレクトリに復元',
    es: 'Restaurar en un directorio nuevo',
  },
  'Snapshot restored': {
    zh: '快照已恢复',
    ja: '復元しました',
    es: 'Copia restaurada',
  },
  'files restored to': {
    zh: '个文件已恢复至',
    ja: 'ファイルの復元先',
    es: 'archivos restaurados en',
  },
  'Copy path': {
    zh: '复制路径',
    ja: 'パスをコピー',
    es: 'Copiar ruta',
  },
  Copied: {
    zh: '已复制',
    ja: 'コピーしました',
    es: 'Copiado',
  },
};
