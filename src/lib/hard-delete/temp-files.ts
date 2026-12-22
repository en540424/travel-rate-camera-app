/** Web は写真・キャッシュ・一時ファイルを持たない（設計書 §10）。何もしない */
export async function clearImageCache(): Promise<void> {}

export async function removeCsvTempFiles(_stopped?: () => boolean): Promise<void> {}

export async function removeCaptureCache(_name: string): Promise<void> {}
