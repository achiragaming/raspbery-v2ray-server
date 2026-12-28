use super::Res;
use crate::app::App;
use gateway_http::server::Request;
use std::rc::Rc;

pub async fn show(app: &App, request: &Request) -> Res {
    if request.url.param("check").is_some() {
        app.updates.check(app, false).await?;
    }
    Ok(app.updates.show(app))
}

pub async fn check(app: &App) -> Res {
    app.updates.check(app, true).await?;
    Ok(app.updates.show(app))
}

pub fn start(app: &Rc<App>) -> Res {
    app.updates.start(app)?;
    Ok(app.updates.show(app))
}
