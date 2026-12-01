module demo
  !! The demo module.
  !!======================
  !! More on it.
  implicit none
  real :: a, b !! a and b
contains
  !> Solves it.
  subroutine solve(n, x)
    integer, intent(in) :: n
    !! the size
    real, intent(inout) :: x(n)
    real :: t !! a local
    t = 0
    !> not a doc: in the executable part
    x = x + t
  end subroutine solve
end module demo
