export type MapPin = {
  id: string;
  lat: number;
  lng: number;
  title: string;
  subtitle?: string;
  /** 購入済みの記録がある場所・候補だけの場所・記録の無い場所 */
  kind: 'purchased' | 'candidate' | 'place';
};

export type MapCanvasProps = {
  pins: MapPin[];
  here: { lat: number; lng: number } | null;
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  /** ピンの選択が外れた時（地図の何も無い所を押した等。iOS の Marker の onDeselect）。選択中の表示を消すため */
  onDeselect?: (id: string) => void;
  height?: number;
  /**
   * 地図の長押しで地点を選ぶ（2026-12-02）。渡さない時は長押しで何もしない（閲覧のみ・案内の時）。
   * 選んだだけでは保存しない（画面が確認してから場所の追加へ進む）。代替表示（Web・地図の無い Build）では呼ばれない
   */
  onLongPress?: (coord: { lat: number; lng: number }) => void;
  /** 長押しで選んだ、まだ保存していない地点（保存済みのピンと色を変えて出す）。表示範囲の計算には入れない（地図が跳ねないように） */
  draftPin?: { lat: number; lng: number; title: string } | null;
  /** 最初の表示範囲に含める地点（場所の編集で、保存済み・選んだ座標が見えるように）。描き直す時は呼び出し側が key を変える */
  focus?: { lat: number; lng: number } | null;
};
