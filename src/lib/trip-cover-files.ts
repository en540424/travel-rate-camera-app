/** 旅行の表紙の写真（Web。見本用）。写真の置き場が無いので、画像の URI をそのまま持つ。native は `trip-cover-files.native.ts` */
export function coverPhotoUri(photo: string): string | null {
  return photo === '' ? null : photo;
}

export async function storeCoverPhoto(sourceUri: string, _name: string): Promise<string> {
  return sourceUri;
}

export async function coverSourceSize(_uri: string): Promise<number | null> {
  return null;
}
