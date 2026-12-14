import assert from 'node:assert/strict';

export async function verifyHomeBooking(page) {
 const booking=page.locator('.whatsapp-booking');
 assert.equal(await booking.count(),1);
 assert.ok(await booking.evaluate(link=>{
  link.scrollIntoView({block:'center',behavior:'instant'});
  const box=link.getBoundingClientRect();
  const reachable=link.matches('a[href^="https://wa.me/"][referrerpolicy="no-referrer"]') &&
   link.tabIndex===0 && link.getAttribute('aria-label')?.includes('WhatsApp') &&
   box.width>=44 && box.height>=44 &&
   link.contains(document.elementFromPoint(box.left+box.width/2,box.top+box.height/2));
  window.scrollBy({top:innerHeight,behavior:'instant'});
  return reachable && link.getBoundingClientRect().bottom<=0;
 }),'Home must keep one accessible WhatsApp link with a reachable touch target that scrolls away');
}

export async function verifyCheckinEdges(action) {
 // Align the control with the former floating link and hit-test without opening WhatsApp.
 const reachable=await action.evaluate(button=>{
  const mobile=matchMedia('(max-width:760px)').matches;
  const before=button.getBoundingClientRect();
  const y=innerHeight-(mobile?110:51);
  window.scrollBy({top:before.top+before.height/2-y,behavior:'instant'});
  const box=button.getBoundingClientRect();
  return [box.left+6,box.right-6].every(x=>button.contains(document.elementFromPoint(x,box.top+box.height/2)));
 });
 assert.ok(reachable,'Both edges of the home check-in action must receive taps while scrolling');
}
