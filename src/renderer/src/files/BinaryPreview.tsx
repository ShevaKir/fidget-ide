import { lazy, Suspense } from 'react';
import { Loading } from '../ui';
import { ImagePreview } from './ImagePreview';
import { previewKind } from './preview';

// Heavy panels load only when such a file opens: pdf.js and three.js are large.
const PdfPreview = lazy(() =>
  import('./PdfPreview').then((module) => ({ default: module.PdfPreview })),
);
const ModelPreview = lazy(() =>
  import('./ModelPreview').then((module) => ({ default: module.ModelPreview })),
);
const DocumentPreview = lazy(() =>
  import('./DocumentPreview').then((module) => ({ default: module.DocumentPreview })),
);
const SheetPreview = lazy(() =>
  import('./SheetPreview').then((module) => ({ default: module.SheetPreview })),
);
const SlidesPreview = lazy(() =>
  import('./SlidesPreview').then((module) => ({ default: module.SlidesPreview })),
);

interface BinaryPreviewProps {
  path: string;
  /** Bumped when the file changes on disk. */
  version: number;
  onInfo(info: string | null): void;
}

/** The preview of a file that is not read as text, in the file view and in its review (D-173). */
export function BinaryPreview({ path, version, onInfo }: BinaryPreviewProps) {
  const kind = previewKind(path);
  return (
    <Suspense fallback={<Loading />}>
      {kind === 'image' && <ImagePreview path={path} version={version} onInfo={onInfo} />}
      {kind === 'pdf' && <PdfPreview path={path} version={version} />}
      {kind === 'model' && <ModelPreview path={path} version={version} />}
      {kind === 'document' && <DocumentPreview path={path} version={version} />}
      {kind === 'sheet' && <SheetPreview path={path} version={version} />}
      {kind === 'slides' && <SlidesPreview path={path} version={version} />}
    </Suspense>
  );
}
