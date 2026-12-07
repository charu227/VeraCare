function openRxLightbox(src){
  const lb = document.getElementById('rx-lightbox');
  document.getElementById('rx-lightbox-img').src = src;
  lb.style.display = 'flex';
}
document.addEventListener('keydown', e => {
  if(e.key==='Escape') document.getElementById('rx-lightbox').style.display='none';
});
