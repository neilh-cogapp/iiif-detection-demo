import { type IIIFImage } from '@/lib/iiif';
import StatusIcon from './StatusIcon';
import { ImageStatus } from '@/types/image';

export default function ThumbnailRow({
  image,
  selected,
  status,
  detectionCount,
  disabled,
  onClick,
}: {
  image: IIIFImage;
  selected: boolean;
  status: ImageStatus;
  detectionCount: number;
  disabled: boolean;
  onClick: () => void;
}) {
  // While the manifest is batch-processing (`disabled`), keep completed rows
  // clickable so their detections can be viewed without waiting for the whole
  // manifest. Pending rows stay disabled — selecting one would start a second
  // inference concurrent with the batch.
  const rowDisabled = disabled && status !== 'done';
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        disabled={rowDisabled}
        className={[
          'w-full flex gap-2 items-center rounded-md px-2 py-1.5 text-left',
          'transition-colors hover:bg-muted/60 disabled:opacity-50 disabled:cursor-not-allowed',
          selected ? 'bg-muted' : '',
        ].join(' ')}
      >
        <div className="size-12 shrink-0 rounded bg-muted overflow-hidden border">
          {image.thumbnailUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={image.thumbnailUrl}
              alt=""
              className="size-full object-cover"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).style.visibility = 'hidden';
              }}
            />
          ) : null}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium truncate" title={image.label}>
            {image.label}
          </p>
          <p className="text-[12px] text-muted-foreground">
            {image.width}×{image.height}
          </p>
        </div>
        {detectionCount > 0 && (
          <span className="shrink-0 inline-flex items-center justify-center rounded-full bg-primary text-primary-foreground text-[12px] font-semibold min-w-[1.25rem] h-5 px-1.5">
            {detectionCount}
          </span>
        )}
        <StatusIcon status={status} />
      </button>
    </li>
  );
}
