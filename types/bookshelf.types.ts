export interface BookshelfConfig {
  url: string;
  apiKey: string;
}

export interface QualityProfile {
  id: number;
  name: string;
  upgradeAllowed: boolean;
  cutoff: number;
}

export interface BookFileResource {
  id: number;
  bookId: number;
  editionId?: number;
  authorId?: number;
  path: string;
  size: number;
  dateAdded?: string;
  quality?: {
    quality?: {
      id: number;
      name: string;
    };
  };
}
