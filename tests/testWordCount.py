import ebooklib
from ebooklib import epub
from bs4 import BeautifulSoup

def count_words_in_epub(epub_path):
    """
    Calculates the total word count of an EPUB file.

    Args:
        epub_path (str): The file path to the EPUB book.

    Returns:
        int: The total word count, or 0 if the file cannot be processed.
    """
    try:
        book = epub.read_epub(epub_path)
        total_words = 0

        # Iterate through all documents in the EPUB
        for item in book.get_items_of_type(ebooklib.ITEM_DOCUMENT):
            # Extract content as HTML
            content = item.get_content()
            
            # Use BeautifulSoup to parse HTML and get plain text
            soup = BeautifulSoup(content, 'html.parser')
            text = soup.get_text()
            
            # Split text into words and add to the total count
            total_words += len(text.split())

        return total_words

    except Exception as e:
        print(f"Error processing file: {e}")
        return 0


if __name__ == "__main__":
    # Replace with the actual path to your EPUB file
    epub_file_path = '/workspaces/libarr/tests/res/forced_alignment/aliceinwonderland.epub' 
    
    word_count = count_words_in_epub(epub_file_path)
    
    if word_count > 0:
        print(f"The total word count is: {word_count:,}")