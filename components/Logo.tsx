// Shapes match the files in brand/. The symbol uses the small-size drawing, the wordmark the version for dark backgrounds.
export function Symbol({ size }: { size: number }) {
  return <svg width={size} height={size} viewBox="0 0 256 256" fill="currentColor" aria-hidden="true" className="bird"><path fillRule="evenodd" d="M248 118L175.93 54.81A100 100 0 1 0 201.35 170.67Q216 137.79 248 118zM70 126.4a46 46 0 1 1 92 0a46 46 0 1 1 -92 0z" /><circle className="lid" cx="116" cy="126.4" r="48" /></svg>;
}
export function Wordmark({ height, label }: { height: number; label: string }) {
  return <svg width={(height * 645) / 256} height={height} viewBox="0 0 645 256" fill="currentColor" role="img" aria-label={label} className="bird"><path fillRule="evenodd" d="M202 137.9L135 86.75A75.8 75.8 0 1 0 158.25 177.83Q169.35 152.9 202 137.9zM62.3 143.7a32.2 32.2 0 1 1 64.4 0a32.2 32.2 0 1 1 -64.4 0zM226 222V72H260V90.7A63 63 0 0 1 305.36 72V106A45.36 45.36 0 0 0 260 151.36V222zM327.76 222V72H361.76V90.7A67.5 67.5 0 0 1 462.76 139.5V222H428.76V139.5A33.5 33.5 0 0 0 361.76 139.5V222zM494.96 72h34v150h-34zM494.96 19.3h34v34h-34zM574.44 222V106H549.96V72H574.44V19.3H608.44V72H632.92V106H608.44V222z" /><circle className="lid" cx="94.5" cy="143.7" r="33.5" /></svg>;
}
