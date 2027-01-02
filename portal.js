'use strict';

const guide = document.getElementById('guide');
document.getElementById('help').addEventListener('click', () => guide.showModal());
guide.querySelector('.dismiss').addEventListener('click', () => guide.close());
guide.addEventListener('click', event => {
  if (event.target !== guide) return;
  const {left, right, top, bottom} = guide.getBoundingClientRect();
  if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) guide.close();
});
