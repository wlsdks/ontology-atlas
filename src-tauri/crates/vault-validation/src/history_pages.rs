//! Asking Git about more paths than one walk takes, without losing a row.

use hardened_git::{GitReadError, GitRunError};
use source_scan::MAX_DATED_PATHS;

type Answers<T> = Result<Vec<Option<T>>, GitReadError>;

/// The answer of `read` for every one of `paths`, in order, [`MAX_DATED_PATHS`] a walk. A page whose
/// history is past the output bound is asked again in halves, down to one path, which is then
/// unanswered; any other failure ends the whole read. O(paths / page) walks.
pub(crate) fn in_pages<P, T: Clone>(paths: &[P], read: &dyn Fn(&[P]) -> Answers<T>) -> Answers<T> {
    let mut answers = Vec::with_capacity(paths.len());
    for page in paths.chunks(MAX_DATED_PATHS) {
        read_halving(page, read, &mut answers)?;
    }
    Ok(answers)
}

fn read_halving<P, T: Clone>(
    page: &[P],
    read: &dyn Fn(&[P]) -> Answers<T>,
    answers: &mut Vec<Option<T>>,
) -> Result<(), GitReadError> {
    match read(page) {
        Ok(mut answered) => {
            answered.resize(page.len(), None);
            answers.append(&mut answered);
            Ok(())
        }
        Err(GitReadError::Run(GitRunError::OutputTooLarge)) if page.len() > 1 => {
            let (first, second) = page.split_at(page.len() / 2);
            read_halving(first, read, answers)?;
            read_halving(second, read, answers)
        }
        Err(GitReadError::Run(GitRunError::OutputTooLarge)) => {
            answers.push(None);
            Ok(())
        }
        Err(error) => Err(error),
    }
}

#[cfg(test)]
mod tests {
    use std::cell::RefCell;

    use super::*;

    #[test]
    fn every_path_is_asked_once_in_order_and_a_page_too_large_is_halved() {
        let paths: Vec<usize> = (0..1_300).collect();
        let asked = RefCell::new(Vec::new());
        let answers = in_pages(&paths, &|page: &[usize]| {
            asked.borrow_mut().push(page.len());
            // Path 600 alone holds too much history.
            if page.contains(&600) {
                return Err(GitRunError::OutputTooLarge.into());
            }
            Ok(page.iter().map(|path| Some(*path)).collect())
        })
        .expect("answered");
        let expected: Vec<Option<usize>> = paths
            .iter()
            .map(|path| (*path != 600).then_some(*path))
            .collect();
        assert_eq!(answers, expected);
        assert_eq!(asked.borrow().len(), 3 + 2 * 9, "two walks a halving");
        assert!(asked.borrow().iter().all(|size| *size <= MAX_DATED_PATHS));
    }

    #[test]
    fn another_failure_ends_the_read() {
        let walks = RefCell::new(0);
        let failed = in_pages::<usize, usize>(&[1; 1_300], &|_| {
            *walks.borrow_mut() += 1;
            Err(GitRunError::Stopped.into())
        });
        assert!(matches!(
            failed,
            Err(GitReadError::Run(GitRunError::Stopped))
        ));
        assert_eq!(*walks.borrow(), 1);
    }
}
