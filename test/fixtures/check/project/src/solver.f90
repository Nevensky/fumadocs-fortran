!> A diagonal solver: it solves \( A x = b \) where \( A \) is diagonal.
!>
!> @note
!> Every diagonal entry must be nonzero.
!> @endnote
module solver
  use kinds, only: dp
  implicit none
  private
  public :: solve

contains

  !> Solves the system, one entry at a time.
  subroutine solve(a, b, x)
    !> the diagonal of \( A \)
    real(dp), intent(in) :: a(:)
    !> the right-hand side
    real(dp), intent(in) :: b(:)
    !> the solution
    real(dp), intent(out) :: x(:)
    x = b / a
  end subroutine solve

end module solver
