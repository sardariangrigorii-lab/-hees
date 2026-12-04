let detector;
self.onmessage=async ({data})=>{
  try {
    if(data.type==='init') {
      const {createDetector}=await import('./vision.js');
      detector=await createDetector();
      self.postMessage({ready:true});
      return;
    }
    const vector=await detector.detect(data.bitmap,data.time,data.width,data.height);
    self.postMessage({vector});
  } catch(error) {
    self.postMessage({error:String(error?.message || error)});
  } finally {data.bitmap?.close();}
};
