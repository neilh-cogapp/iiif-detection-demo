
import { ImageStatus } from '@/types/image';
import { CheckCircle2, Loader2, XCircle } from 'lucide-react';

export default function StatusIcon({ status }: { status: ImageStatus }) {
  if (status === "processing")
    return <Loader2 className="size-3.5 animate-spin text-muted-foreground" />;
  if (status === "done")
    return <CheckCircle2 className="size-3.5 text-green-600" />;
  if (status === "error") return <XCircle className="size-3.5 text-destructive" />;
  return <span className="size-3.5" aria-hidden />;
}
