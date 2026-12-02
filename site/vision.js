const EYES=[[362,385,387,263,373,380],[133,158,160,33,144,153]];

// MediaPipe normalizes x and y to different frame dimensions. Compare eyelid
// distances in pixels so the same opening has the same ratio on any camera.
export function eyesOpen(points,width,height){
  function distance(i,j){
    return Math.hypot((points[i].x-points[j].x)*width,(points[i].y-points[j].y)*height);
  }
  return EYES.every(([inner,upper1,upper2,outer,lower2,lower1])=>{
    const span=distance(inner,outer);
    const opening=(distance(upper1,lower1)+distance(upper2,lower2))/2;
    // 0.15 in pixels corresponds to the original 0.20 at the default 4:3.
    return span>0 && opening>=.15*span;
  });
}

export async function createDetector() {
  const vendor=new URL('./vendor/',import.meta.url);
  const {FaceLandmarker,FilesetResolver}=await import(new URL('vision_bundle.js',vendor));
  const wasm=await FilesetResolver.forVisionTasks(new URL('wasm',vendor).href);
  const face=await FaceLandmarker.createFromOptions(wasm,{
    baseOptions:{modelAssetPath:new URL('face_landmarker.task',vendor).href,delegate:'CPU'},
    runningMode:'VIDEO',numFaces:1,outputFacialTransformationMatrixes:true
  });
  let estimator;
  try{
    const {loadEstimator}=await import(new URL('blazegaze/runtime.js',vendor));
    estimator=await loadEstimator();
    const canvas=typeof OffscreenCanvas==='function'?new OffscreenCanvas(1,1):document.createElement('canvas');
    const context=canvas.getContext('2d',{willReadFrequently:true});
    return {
      async detect(frame,time,width,height){
        const result=face.detectForVideo(frame,time);
        const points=result.faceLandmarks[0];
        if(!points || !eyesOpen(points,width,height))return null;
        if(canvas.width!==width || canvas.height!==height){canvas.width=width;canvas.height=height;}
        context.drawImage(frame,0,0,width,height);
        const pixels=context.getImageData(0,0,width,height);
        return estimator.estimate(pixels,result);
      },
      close(){estimator.close();face.close();}
    };
  }catch(error){estimator?.close();face.close();throw error;}
}

// A single pending request prevents stale frames building up on a slow device.
// MediaPipe needs WebGL even with the CPU delegate: fail early with a clear reason.
function hasWebGL(){
  try{
    const c=typeof OffscreenCanvas==='function'?new OffscreenCanvas(1,1):document.createElement('canvas');
    return Boolean(c.getContext('webgl2') || c.getContext('webgl'));
  }catch{return false;}
}
// Safari before 17 has OffscreenCanvas but MediaPipe cannot use it in a worker.
function oldSafari(){
  const ua=typeof navigator==='object' ? navigator.userAgent : '';
  const m=/Version\/(\d+)[^ ]* (Mobile\/\S+ )?Safari\//.exec(ua);
  return Boolean(m) && !/Chrome|Chromium|Edg\//.test(ua) && Number(m[1])<17;
}
export async function openVision() {
  if(!hasWebGL()){const e=Error('WebGL недоступен');e.name='NoWebGLError';throw e;}
  if (typeof Worker === 'undefined' || typeof createImageBitmap !== 'function' ||
      typeof OffscreenCanvas === 'undefined' || oldSafari()) return createDetector();
  let worker, pending, timeout, fallback, closed=false, restarts=0;
  function settle(error,result) {
    clearTimeout(timeout);
    if (!pending) return;
    const {resolve,reject}=pending;
    pending=null;
    if (error) reject(error); else resolve(result);
  }
  function send(message,transfer=[]) {
    // One request at a time: a second caller gets no frame rather than a wrong one.
    if (pending) return Promise.resolve(null);
    return new Promise((resolve,reject)=>{
      pending={resolve,reject};
      // Init includes downloading ~23 MB of models: give slow connections time.
      timeout=setTimeout(()=>settle(Error('Истекло время обработки кадра')),message.type==='init'?120000:5000);
      try { worker.postMessage(message,transfer); } catch(error) { settle(error); }
    });
  }
  async function spawn() {
    worker=new Worker(new URL('./vision-worker.js',import.meta.url));
    worker.onmessage=({data})=>settle(data.error ? Error(data.error) : null,data.vector);
    worker.onerror=()=>settle(Error('Обработчик камеры недоступен'));
    await send({type:'init'});
  }
  try {
    await spawn();
  } catch {
    worker?.terminate();
    return createDetector();
  }
  return {
    async detect(video,time,width,height) {
      if (fallback) return fallback.detect(video,time,width,height);
      let bitmap;
      try {
        bitmap=await createImageBitmap(video);
      } catch {
        // A frame that cannot be copied (e.g. the video is between sizes) is just skipped.
        return null;
      }
      try {
        if (closed) return null;
        const vector=await send({type:'frame',bitmap,time,width,height},[bitmap]);
        restarts=0;
        return vector;
      } catch(error) {
        if (closed) return null;
        worker.terminate();
        // A single stall or error restarts the worker; only repeated failures move to the main thread.
        if (++restarts<=2) {
          try { await spawn(); if (closed) worker.terminate(); return null; } catch { worker?.terminate(); }
        }
        fallback=await createDetector();
        if (closed) {fallback.close();return null;}
        return fallback.detect(video,time,width,height);
      } finally {bitmap?.close();}
    },
    close() {closed=true;worker?.terminate();settle(Error('Камера выключена'));fallback?.close();}
  };
}
