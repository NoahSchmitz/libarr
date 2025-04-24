document.addEventListener("DOMContentLoaded", function () {
  document.querySelectorAll('.srcbutton').forEach(btn => {
    btn.addEventListener('click', () => {
      // Toggle active button
      document.querySelectorAll('.srcbutton').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      // Toggle iframes
      document.querySelectorAll('.iframe-container iframe').forEach(iframe => {
        iframe.classList.toggle('active', iframe.id === 'iframe-' + btn.id);
      });
    });
  });
    
});