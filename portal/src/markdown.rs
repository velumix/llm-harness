use pulldown_cmark::{html, Event, Options, Parser};

/// Converts Markdown to safe HTML for rendering streamed LLM outputs.
/// Raw HTML blocks/inline HTML from model output are escaped to prevent XSS.
pub fn render_markdown_safe(input: &str) -> String {
    let mut opts = Options::empty();
    opts.insert(Options::ENABLE_TABLES);
    opts.insert(Options::ENABLE_STRIKETHROUGH);
    opts.insert(Options::ENABLE_TASKLISTS);

    let parser = Parser::new_ext(input, opts).map(|event| match event {
        Event::Html(raw) | Event::InlineHtml(raw) => Event::Text(raw),
        other => other,
    });

    let mut out = String::with_capacity(input.len() + 128);
    html::push_html(&mut out, parser);
    out
}
