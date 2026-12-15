/** Minimal typing for the parts of JSTS (via @turf/jsts) used by the buffer engine. */
declare module '@turf/jsts' {
  interface JstsGeometry {
    isEmpty(): boolean;
  }
  interface JstsApi {
    GeoJSONReader: new () => { read(geometry: unknown): JstsGeometry };
    GeoJSONWriter: new () => { write(geometry: JstsGeometry): { type: string; coordinates: unknown } };
    BufferOp: { bufferOp(geometry: JstsGeometry, distance: number, quadrantSegments: number): JstsGeometry };
  }
  const jsts: JstsApi;
  export default jsts;
}
