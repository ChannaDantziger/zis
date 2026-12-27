// Standard W3C timing on test documents, not part of the production build.
// Record readiness after page content/last finished resource, excluding the
// network-idle validation tail. Ignore mutations of clocks and animation styles.
export function startTiming() {
  let scheduled = false;
  const paint = () => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      scheduled = false;
      if (!document.body?.innerText.trim()) return;
      const visible = [...document.images].filter(el=>{
        const rect=el.getBoundingClientRect();
        return rect.top<innerHeight && rect.bottom>0 && rect.width>0 && rect.height>0;
      });
      if (visible.some(image=>!image.complete) || document.querySelector('.mantine-Loader-root,[aria-busy=true]')) return;
      performance.mark('screen-presented');
    }));
  };
  const observer = new MutationObserver(paint);
  observer.observe(document,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['src','aria-busy']});
  new PerformanceObserver(paint).observe({type:'resource',buffered:true});
  addEventListener('load',paint,true);
  addEventListener('scroll',paint,true);
}
export function timing() {
  const nav = performance.getEntriesByType('navigation')[0];
  const resources = performance.getEntriesByType('resource').filter(r => r.name.startsWith(location.origin + '/'));
  const api = resources.filter(r => new URL(r.name).pathname.startsWith('/api/'));
  const images = resources.filter(r=>r.initiatorType==='img'||/\.(png|webp|jpe?g|svg)(\?|$)/.test(r.name));
  const scripts = resources.filter(r=>r.name.includes('.js'));
  const total=(rows,key)=>rows.reduce((sum,row)=>sum+row[key],0);
  const markers=[...document.querySelectorAll('img')].filter(image=>{
    const bounds=image.getBoundingClientRect();
    return bounds.top<innerHeight && bounds.bottom>0 && bounds.width>0 && bounds.height>0;
  });
  const all = [nav,...resources];
  return {
    ready:Math.round(performance.getEntriesByName('screen-presented').at(-1)?.startTime ?? 0),
    lastByte:Math.round(Math.max(...all.map(r=>r.responseEnd))),load:Math.round(nav.loadEventEnd), ttfb:Math.round(nav.responseStart),
    fcp:Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime || 0),
    transfer:total(all,'transferSize'), requests:all.length,
    cached:resources.filter(item=>item.transferSize===0&&item.decodedBodySize>0).length,
    api:api.length,apiBytes:total(api,'encodedBodySize'),apiTransferred:total(api,'transferSize'),
    apiHeaders:Math.round(Math.max(0,...api.map(r=>r.responseStart-r.startTime))),
    imageBytes:total(images,'transferSize'),imagePayload:total(images,'encodedBodySize'),
    images:images.length,scriptBytes:total(scripts,'transferSize'),scriptBody:total(scripts,'encodedBodySize'),
    thumbs:images.filter(i=>i.name.includes('.webp')).length,
    visible:markers.length,broken:markers.filter(i=>i.complete&&i.naturalWidth===0).length,
    visibleReady:markers.every(i=>i.complete&&i.naturalWidth>0),
    finalPath:location.pathname, alerts:[...document.querySelectorAll('[role=alert]')].filter(el=>el.getBoundingClientRect().height>0).length,
    headings:[...document.querySelectorAll('h1,h2,h3')].slice(0,5).map(el=>el.textContent.slice(0,25)).join('|'),
    textLength:document.body.innerText.length, resources:resources.map(r=>r.name.slice(location.origin.length).split('?')[0]),
  };
}
