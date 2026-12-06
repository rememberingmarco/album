const MIB=1024*1024;
const PARTS_PER_OBJECT=10000;
export const DEFAULT_PART_SIZE=8*MIB;

// Keep the historical part size for resumed uploads. New, larger originals
// scale the part size to stay within the object store's multipart part count.
export function uploadSizing(size){
  const partSize=Math.max(DEFAULT_PART_SIZE,Math.ceil(size/PARTS_PER_OBJECT/MIB)*MIB);
  return {partSize,parts:Math.ceil(size/partSize)};
}
