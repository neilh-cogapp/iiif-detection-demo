import { IIIFImage } from "@/lib/iiif";

export interface ImageSource {
  image: HTMLImageElement;
  name: string;
  iiifMetadata?: IIIFImage;
}

export type ImageStatus = "idle" | "processing" | "done" | "error";
