  document.addEventListener('DOMContentLoaded', function() {
    const footer = document.querySelector('footer');
    const commentEl = document.getElementById('tcomment');
    if (footer && commentEl) {
      footer.parentNode.insertBefore(commentEl, footer.nextSibling);
    }
    twikoo.init({
      envId: 'https://simplopedia.netlify.app/.netlify/functions/twikoo',
      el: '#tcomment',
      path: location.pathname,
    });
  });
