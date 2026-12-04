'use strict';

// OpenCV DICT_4X4_50, IDs 0..3 in the order a8, h8, h1, a1 used by ChessVision.
const boardMarkerNames = ['a8', 'h8', 'h1', 'a1'];
AR.DICTIONARIES.CHESS_CORNERS = {nBits: 16, tau: 1, codeList: [0xb532, 0x0f9a, 0x332d, 0x9946]};

function createBoardTracker() {
  const detector = new AR.Detector({dictionaryName: 'CHESS_CORNERS', maxHammingDistance: 0});
  const image = document.createElement('canvas');
  image.width = 640;
  image.height = 480;
  const ctx = image.getContext('2d', {willReadFrequently: true});
  let anchor, count, start, lastTime, lastFrame, lastSample, previous;
  function reset() {
    anchor = null; count = 0; start = 0; lastTime = -1; lastFrame = -1; lastSample = -1;
    previous = {ready:false, points:null, hint:'Покажите камере все четыре угловые метки доски.'};
  }
  reset();
  function inspect(video, now, decodedFrames) {
    const frames = video.getVideoPlaybackQuality?.().totalVideoFrames;
    const frame = decodedFrames || frames || video.webkitDecodedFrameCount || 0;
    if (!frame || !video.videoWidth || video.paused || video.srcObject?.getVideoTracks()[0]?.readyState !== 'live'
        || (frame === lastFrame && now-lastTime > 850)) {
      reset();
      return {ready:false, points:null, hint:'Нет свежего изображения. Проверьте камеру и освещение доски.'};
    }
    if (frame === lastFrame || (lastSample >= 0 && now-lastSample < 85)) return previous;
    if (lastTime >= 0 && now-lastTime > 500) { anchor=null; count=0; }
    lastTime=now; lastSample=now; lastFrame=frame;
    // Same central 4:3 crop as the preview and the calibration overlay.
    const w=video.videoWidth, h=video.videoHeight, cw=Math.min(w,h*4/3), ch=cw*3/4;
    ctx.drawImage(video,(w-cw)/2,(h-ch)/2,cw,ch,0,0,640,480);
    const markers = detector.detect(ctx.getImageData(0,0,640,480));
    const positions = Array(4).fill(null);
    let duplicate=false;
    for (const marker of markers) {
      if (positions[marker.id]) duplicate=true;
      positions[marker.id] = {x:marker.corners.reduce((s,p)=>s+p.x,0)/4,
                               y:marker.corners.reduce((s,p)=>s+p.y,0)/4};
    }
    const missing=boardMarkerNames.filter((_,i)=>!positions[i]);
    let hint='';
    if (duplicate) hint='В кадре повторяется угловая метка. Оставьте только одну доску.';
    else if (missing.length===4) hint='Поднимите планшет, чтобы вся доска и четыре угловые метки попали в кадр.';
    else if (missing.length) hint='Видно '+(4-missing.length)+' из 4. Откройте углы '+missing.join(', ')+' или немного отодвиньте камеру.';
    else {
      const cross=positions.map((p,i)=>{
        const q=positions[(i+1)%4], r=positions[(i+2)%4];
        return (q.x-p.x)*(r.y-q.y)-(q.y-p.y)*(r.x-q.x);
      });
      if (cross.some(area=>area<11000) || positions.some(p=>p.x<8||p.y<8||p.x>632||p.y>472)) {
        hint='Покажите всю доску сверху. Проверьте положение угловых меток и оставьте вокруг них небольшой отступ.';
      }
    }
    if (hint) {
      anchor=null; count=0; previous={ready:false,points:null,hint}; return previous;
    }
    if (!anchor || positions.some((p,i)=>Math.hypot(p.x-anchor[i].x,p.y-anchor[i].y)>5)) {
      anchor=positions; count=0; start=now;
    }
    count++;
    previous={ready:count>=6 && now-start>=500,points:positions.map(p=>({x:p.x*1.25,y:p.y*1.25})),
              hint:'Все четыре угла видны. Подержите камеру неподвижно.'};
    return previous;
  }
  return {reset,inspect};
}
