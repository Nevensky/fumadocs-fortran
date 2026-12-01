!> A module with cpp branches.
module legacy_m
#ifdef USE_MPI
  use mpi_f08, only: MPI_Comm
#endif
  implicit none
contains
#ifdef USE_MPI
  subroutine total(x, comm)
    real(WP), intent(inout) :: x
    type(MPI_Comm), intent(in) :: comm
  end subroutine total
#else
  subroutine total(x)
    real(WP), intent(inout) :: x
  end subroutine total
#endif
end module legacy_m
