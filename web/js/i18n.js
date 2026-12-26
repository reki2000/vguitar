// 日本語の文をそのまま鍵にした対訳。T(文, 値…) が {0} {1}… を埋めて返す。DOM がない環境(テスト、書き出し)では日本語。
const KEY = 'vguitar:lang';
const pick = () => {
  if (!globalThis.document) return 'ja';
  const ok = v => v === 'ja' || v === 'en' ? v : null;
  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch { /* 保存できない環境では URL とブラウザの言語で決める */ }
  return ok(new URLSearchParams(location.search).get('lang')) ?? ok(saved) ?? (/^ja\b/i.test(navigator.language) ? 'ja' : 'en');
};
export const lang = pick();
/** 同じ日本語を訳し分けたいときは「ミドル##音域」のように ## の後へ区別を書く(画面には出ない) */
export const T = (ja, ...v) => ((lang === 'en' && EN[ja]) || ja.split('##')[0]).replace(/\{(\d)\}/g, (_, i) => v[i]);

/** もう一方の言語で開き直す。URL に付けるのは、保存できない環境でも切り替わるように */
export function switchLang() {
  const to = lang === 'ja' ? 'en' : 'ja', u = new URL(location.href);
  try { localStorage.setItem(KEY, to); } catch { /* 上と同じ */ }
  u.searchParams.set('lang', to);
  location.replace(u);
}
/** HTML に書いてある日本語を置き換える。長い説明文は lang 属性で書き分け、CSS で片方だけ見せる */
export function translatePage() {
  document.documentElement.lang = lang;
  if (lang === 'ja') return;
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (w.nextNode()) { const n = w.currentNode, s = n.data.trim(); if (s && EN[s]) n.data = n.data.replace(s, EN[s]); }
  for (const el of document.body.querySelectorAll('[aria-label]')) el.setAttribute('aria-label', T(el.getAttribute('aria-label')));
}

export const EN = {
  // 上の帯
  '弾く': 'Perform', 'プリセット': 'Preset', '保存': 'Save', '削除': 'Delete', '入出力': 'Import / export', '波形': 'Scope',
  'プリセット名': 'Preset name', 'この音を保存': 'Save this sound', 'やめる': 'Cancel',
  'いまの音作り(JSON)。別の設定を貼り付けて読み込むこともできる': 'Current sound (JSON). You can also paste other settings here and load them',
  'コピー': 'Copy', '読み込む': 'Load', '閉じる': 'Close',
  '付属': 'Built-in', '自分のプリセット': 'My presets',
  '「{0}」を保存した': 'Saved “{0}”', '「{0}」を削除した。いまの音はそのまま残っている': 'Deleted “{0}”. The current sound is unchanged',
  'コピーした': 'Copied', '自動でコピーできないので、選択した文字を手でコピーしてください': 'Could not copy automatically. Please copy the selected text by hand',
  'guitar か fx の項目がありません': 'guitar or fx is missing', '設定を読み込んだ': 'Settings loaded', '設定を読めません: {0}': 'Cannot read the settings: {0}',
  // 演奏
  'ギター': 'Guitar', '再生': 'Play', '停止': 'Stop', '曲': 'Song', 'くり返す': 'Loop', '再生位置': 'Playback position', 'テンポ': 'Tempo', '開く': 'Open',
  '演奏データ': 'Score data', '演奏データ(TAB譜かJSON)': 'Score data (tab or JSON)', 'このデータを使う': 'Use this data', '使い方': 'Help',
  '自分のデータ': 'My data', '{0}音・{1}秒': '{0} notes, {1} s', '(弾けない{0}音を省略)': ' ({0} unplayable notes skipped)',
  '音符がありません': 'There are no notes', '演奏データを読めません: {0}': 'Cannot read the score: {0}', '演奏データを差し替えた': 'Score replaced',
  '{0} を開いた': 'Opened {0}', '{0} を開けません: {1}': 'Cannot open {0}: {1}',
  '音を出せません: {0}': 'Cannot play sound: {0}',
  'MIDI入力をつないだ': 'MIDI input connected', 'MIDI機器が見つかりません。つなぐと自動で認識する': 'No MIDI device found. It will be detected when you connect one', 'MIDIを使えません: {0}': 'Cannot use MIDI: {0}',
  // ギター
  'ピックアップ': 'Pickup', 'アーム': 'Arm', 'ピック。ドラッグして弦を弾く': 'Pick. Drag it across the strings',
  'ブリッジ(ハムバッカー)': 'Bridge (humbucker)', 'ブリッジ片側+ミドル': 'Bridge split + middle', 'ミドル': 'Middle', 'ミドル+ネック': 'Middle + neck', 'ネック': 'Neck', '・片コイル': ', split',
  'ボリューム': 'Volume', 'トーン': 'Tone', 'コイルタップ': 'Coil split', 'ピック位置': 'Pick position', 'ピックの硬さ': 'Pick stiffness', '弦高': 'Action', '弦の古さ': 'String age', 'PUとの距離': 'PU distance', 'シールド容量': 'Cable cap.', 'ハムノイズ': 'Hum', '音量': 'Level',
  // ペダル
  'ペダルボード': 'Pedalboard', '左上から順に音が通る。': 'Signal flows from the top left.', '{0}を前へ': 'Move {0} earlier', '{0}を後ろへ': 'Move {0} later', '{0}のスイッチ': '{0} switch',
  'オートワウ': 'Auto-wah', 'コンプレッサー': 'Compressor', 'オーバードライブ': 'Overdrive', 'ディストーション': 'Distortion', 'フェイザー': 'Phaser', 'アンプ': 'Amp', 'コーラス': 'Chorus', 'フランジャー': 'Flanger', 'トレモロ': 'Tremolo', 'ディレイ': 'Delay', 'リバーブ': 'Reverb', 'ダブラー': 'Doubler', 'マスターEQ': 'Master EQ', '低音': 'Low', '中音': 'Mid', '高音': 'High', '超高音': 'Air',
  'ずれ': 'Offset', '音程の揺れ': 'Drift', '広がり': 'Width', 'ホール': 'Hall', 'プレート': 'Plate', 'スプリング': 'Spring',
  '感度': 'Sens', '周波数': 'Freq', 'ミックス': 'Mix', 'サステイン': 'Sustain', 'アタック': 'Attack', 'レベル': 'Level', 'ドライブ': 'Drive', '歪み': 'Drive', '速さ': 'Rate', '深さ': 'Depth', 'フィードバック': 'Feedback',
  '種類': 'Type', 'クリーン': 'Clean', 'クランチ': 'Crunch', 'リード': 'Lead', 'ゲイン': 'Gain', 'ベース': 'Bass', 'ミドル##音域': 'Mid', 'トレブル': 'Treble', 'マスター': 'Master', 'キャビ': 'Cab', 'マニュアル': 'Manual', '波形##揺れ': 'Shape', '丸い': 'round', '中間': 'medium', '四角い': 'square', 'タイム': 'Time', 'ピンポン': 'Ping-pong', '長さ': 'Decay', '{0} 秒': '{0} s',
  // 付属プリセット
  'きらめくクリーン': 'Shimmering clean', 'ハーフトーン・カッティング': 'Half-tone funk', 'クランチ・リズム': 'Crunch rhythm', 'ブルース・リード': 'Blues lead', 'ハードロック': 'Hard rock', '歌うリード': 'Singing lead', 'ジェットフランジャー': 'Jet flanger', '轟音シューゲイズ': 'Shoegaze wall', '70年代フェイズ': '70s phase', 'サーフ・トレモロ': 'Surf tremolo', 'オートワウ・ファンク': 'Auto-wah funk', '直結(アンプなし)': 'Direct (no amp)',
  // 波形の窓
  '波形の窓': 'Waveform window', '出力': 'Output', '弦の信号': 'String signal', '音量の上限': 'Limit', 'ピーク {0} dB': 'Peak {0} dB', '音なし': 'Silent', '{0} ミリ秒': '{0} ms', '時間の幅': 'Time span', 'まとめて縮小中 {0} dB': 'Limiting {0} dB',
  // 弾く画面
  'コード': 'Chords', '指板': 'Fretboard', 'ソロ': 'Solo', '左手': 'Left hand', 'キー': 'Key', 'キー {0}': 'Key {0}', '保つ': 'Hold', '編集': 'Edit', '開放弦': 'Open strings', 'ソロのキー': 'Solo key', 'スケール': 'Scale', '伴奏': 'Backing', '音色': 'Tone', 'エフェクター': 'Effects',
  '変えるコードを選ぶ': 'Pick a chord to change', '根音': 'Root', 'スケールの音': 'Scale notes', 'ここをなぞる': 'Strum here', 'ミュート': 'Mute', 'ポジション': 'Position', '{0}〜{1}フレット': 'Frets {0}–{1}', '{0}弦{1}フレット': 'String {0}, fret {1}',
  '{0}: {1}(6弦から)': '{0}: {1} (from string 6)', '遅れ 約{0} ms・負荷 {1}%': 'Latency ~{0} ms, load {1}%',
  '伴奏を準備中 {0}%': 'Preparing backing {0}%', '伴奏を用意できません: {0}': 'Cannot prepare the backing: {0}', '計算用のスレッドを起動できません': 'Cannot start the render thread',
  '基本': 'Basic', 'テンション': 'Extended', 'dim・aug': 'dim / aug', 'sus・add': 'sus / add', 'メジャー': 'Major', '5(パワーコード)': '5 (power chord)',
  'マイナーペンタ': 'Minor pentatonic', 'メジャーペンタ': 'Major pentatonic', 'ブルース': 'Blues', 'マイナー': 'Minor', 'ドリアン': 'Dorian', 'ハーモニックマイナー': 'Harmonic minor', '琉球': 'Ryukyu', '都節': 'Miyako-bushi',
  '伴奏なし': 'No backing', '伴奏: バラード': 'Backing: ballad', '伴奏: ロック': 'Backing: rock', '伴奏: シャッフル': 'Backing: shuffle',
  // エンジン
  'このブラウザは AudioWorklet に対応していません(https か localhost で開く必要があります)': 'This browser does not support AudioWorklet (the page must be opened over https or on localhost)',
  'engine.wasm を取得できません({0})': 'Cannot fetch engine.wasm ({0})', 'DSP を起動できませんでした': 'The DSP could not start', 'DSP が停止しました。再読み込みしてください': 'The DSP has stopped. Please reload the page',
  // 演奏データの読み取り
  '演奏データが空です': 'The score is empty', 'JSONとして読めません: {0}': 'Not valid JSON: {0}', 'notes の配列がありません': 'The notes array is missing',
  '音符ではありません': 'not a note', 't(拍)は0以上の数値です': 't (beats) must be a number, 0 or more', 's(弦)は1〜6の整数です': 's (string) must be an integer from 1 to 6', 'f(フレット)は0〜{0}です': 'f (fret) must be from 0 to {0}', 'how は {0} のどれかです': 'how must be one of {0}', 'bend は [[拍, 半音], …] です': 'bend must be [[beat, semitones], …]',
  'arm は [[拍, mm], …] です(離すときは null)': 'arm must be [[beat, mm], …] (null to let go)',
  '弦の行がない段があります': 'A block has no string lines', '{0}行目を読めません: {1}': 'Cannot read line {0}: {1}', 'TAB譜の行が見つかりません(例: e|--0--3--|)': 'No tab lines found (example: e|--0--3--|)',
  '{0}弦: {1}フレットはありません(最大{2})': 'String {0}: there is no fret {1} (max {2})', '{0}弦: 「{1}」の前に音がありません': 'String {0}: no note before “{1}”', '{0}弦: 「{1}」は使えない記号です': 'String {0}: “{1}” is not a valid symbol', 'アームの行: 「{0}」は使えない記号です': 'Arm line: “{0}” is not a valid symbol',
  'MIDIファイルではありません': 'Not a MIDI file', 'SMPTE形式のMIDIには対応していません': 'SMPTE-format MIDI is not supported', '音符の入ったトラックがありません': 'No track contains notes',
  // 同梱曲
  'クラシック・民謡': 'Classical and folk', 'ジャンル別': 'By genre', '奏法・音色の見本': 'Technique and tone samples',
  'アルペジオ Am–F–C–G': 'Arpeggio Am–F–C–G', '刻みリフ Em': 'Chugging riff Em', 'ペンタのソロ Am': 'Pentatonic solo Am', '16分カッティング E9': '16th-note funk E9', 'カノンの主題(パッヘルベル)': 'Canon theme (Pachelbel)', 'ハーモニクスの鐘': 'Harmonic bells',
  'グリーンスリーブス(イングランド民謡)': 'Greensleeves (English folk song)', '歓喜の歌(ベートーヴェン)ロック版': 'Ode to Joy (Beethoven), rock version', 'エリーゼのために(ベートーヴェン)': 'Für Elise (Beethoven)', 'メヌエット ト長調(ペツォールト)': 'Minuet in G (Petzold)',
  '無伴奏チェロ組曲第1番 前奏曲(バッハ)冒頭': 'Cello Suite No. 1 Prelude (Bach), opening', 'トッカータ ニ短調(バッハ)冒頭': 'Toccata in D minor (Bach), opening', '山の魔王の宮殿にて(グリーグ)メタル版': 'In the Hall of the Mountain King (Grieg), metal version',
  'カノン(パッヘルベル)ロック版': 'Canon (Pachelbel), rock version',
  '白鳥の湖 情景(チャイコフスキー)': 'Swan Lake, Scene (Tchaikovsky)', '交響曲第40番(モーツァルト)冒頭': 'Symphony No. 40 (Mozart), opening', 'アメイジング・グレイス(賛美歌)': 'Amazing Grace (hymn)', '聖者の行進(黒人霊歌)': 'When the Saints Go Marching In (spiritual)',
  'さくらさくら(日本古謡)': 'Sakura Sakura (Japanese traditional)', '荒城の月(滝廉太郎)前半': 'Kōjō no Tsuki (Rentarō Taki), first half', 'スカボロー・フェア(イングランド民謡)': 'Scarborough Fair (English folk song)', 'ジングルベル(ピアポント)': 'Jingle Bells (Pierpont)',
  'きよしこの夜(グルーバー)': 'Silent Night (Gruber)', '蛍の光(スコットランド民謡)': 'Auld Lang Syne (Scottish folk song)',
  'ブルース・シャッフル A(12小節)': 'Blues shuffle in A (12 bars)', 'スロー・ブルース Am': 'Slow blues Am', 'ワウ・ファンク Dm7': 'Wah funk Dm7', 'フェイズ・ファンクの単音リフ Em': 'Phaser funk single-note riff Em', 'レゲエ Am–Dm–G–C': 'Reggae Am–Dm–G–C', 'スカ C–Am–F–G': 'Ska C–Am–F–G', 'サーフ・ロック Em': 'Surf rock Em',
  'パンク 8ビート G–D–Em–C': 'Punk eighths G–D–Em–C', 'スラッシュ・ギャロップ Em': 'Thrash gallop Em', 'ダイブボム Em': 'Dive bomb Em', 'アームで揺らすサーフ・バラード Am': 'Surf ballad with arm vibrato Am', 'ドゥームな重いリフ Em': 'Heavy doom riff Em', 'ジェット・リフ A': 'Jet riff A',
  'シューゲイズの壁': 'Wall of shoegaze', 'ディレイで重なるアルペジオ': 'Arpeggio layered with delay', 'タッピング Am–F–C–G': 'Tapping Am–F–C–G', 'ネオクラシカル・リード Am': 'Neoclassical lead Am', 'カントリー・ピッキング G': 'Country picking G', 'ボサノバ Dm7–G7–Cmaj7–A7': 'Bossa nova Dm7–G7–Cmaj7–A7',
  'ネオソウル風コード Em9–A13–Dmaj9': 'Neo-soul chords Em9–A13–Dmaj9', 'バラードのアルペジオ G–D–Em–C': 'Ballad arpeggio G–D–Em–C', 'フォークロックのストローク': 'Folk-rock strumming', 'スパニッシュ E–F–G': 'Spanish E–F–G',
  '奏法見本: チョーキング、スライド、レガート': 'Technique: bends, slides, legato', '奏法見本: ハーモニクスと実音': 'Technique: harmonics and fretted notes', '奏法見本: 開放、パームミュート、ブラッシング': 'Technique: open, palm mute, dead notes', '奏法見本: アーム(揺らす、下げる、上げる、離す)': 'Technique: arm (shake, dive, raise, release)',
  '音色確認: 全弦の開放と12フレット': 'Tone check: open strings and 12th fret', '音色確認: 半音階 6弦から1弦': 'Tone check: chromatic, string 6 to 1',
};
