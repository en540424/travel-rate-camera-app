import { NativeModule, requireOptionalNativeModule } from 'expo';

declare class TabiratePdfPreviewNativeModule extends NativeModule {
  /** `file://` の URL と、窓の上に出す題名。出し終わった時に返る（閉じた時ではない） */
  preview: (uri: string, title: string) => Promise<void>;
}

// native の無い Build では null（読み込みの時に投げない）
export default requireOptionalNativeModule<TabiratePdfPreviewNativeModule>('TabiratePdfPreview');
