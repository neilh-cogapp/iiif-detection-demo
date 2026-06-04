export interface ExampleManifest {
  label: string;
  source: string;
  url: string;
}

export const EXAMPLE_MANIFESTS: ExampleManifest[] = [
  {
    label: "Extracts on feast days, everyday interdictions and dietary laws",
    source: "British Library / Endangered Archives Programme",
    url: "https://eap.bl.uk/archive-file/EAP834-1-2-2/manifest",
  },
  {
    label: "Bogus Beast, The Wily Grasser",
    source: "The Fitzwilliam Museum",
    url: "https://api.fitz.ms/data-distributor/iiif/object-13605/manifest",
  },
  {
    label: "Cardamine calliphaea (holotype herbarium sheet)",
    source: "Natural History Museum Denmark",
    url: "https://collections.snm.ku.dk/api/iiif/object/NHMD1689092/manifest",
  },
  {
    label: "Isurolamna Cappetta, 1976",
    source: "Natural History Museum Denmark",
    url: "https://collections.snm.ku.dk/api/iiif/object/NHMD1651659/manifest",
  },
];
