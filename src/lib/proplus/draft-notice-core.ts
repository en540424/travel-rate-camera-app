/** 追加の下書きに「まだ追加していません」を添えるか：書き込みの途中と、保存の結果が分からない間は言わない（書けたかもしれない） */
export function notAddedShown(a: { plain: boolean; busy: boolean; saveUnknown: boolean }): boolean {
  return a.plain && !a.busy && !a.saveUnknown;
}
